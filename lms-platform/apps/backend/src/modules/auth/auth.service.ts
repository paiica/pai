import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron, CronExpression } from "@nestjs/schedule";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { v4 as uuidv4 } from "uuid";
import * as fs from "fs";
import * as path from "path";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { AuditLogService } from "../audit-log/audit-log.service";
import { NotificationsService } from "../notifications/notifications.service";
import {
  UploadsService, PURPOSE_FOLDERS, isLocalDiskAllowed, storageNotConfiguredError,
} from "../uploads/uploads.service";
import { InstitutionsService } from "../institutions/institutions.service";
import { ExamsService } from "../exams/exams.service";
import { RegisterDto } from "./dto/register.dto";
import { LoginDto } from "./dto/login.dto";
import { JwtPayload } from "./strategies/jwt.strategy";
import { encryptSettingValue, decryptSettingValue } from "../../common/utils/settings-crypto";
import { generateTotpSecretBase32, generateTotpUri, verifyTotpCode, generateBackupCodes } from "../../common/utils/totp";
import { attemptTimeLimitSeconds, normalizeExtraTimeMinutes } from "../exams/exam-timing";
import { countCycleAttempts } from "../exams/attempt-cycle";

const BCRYPT_ROUNDS = 12;

// Account-level lockout, independent of the IP-based login throttle —
// credential stuffing spread across many IPs against one target account
// was never actually stopped without this.
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com",
  "outlook.com", "hotmail.com", "hotmail.co.uk", "hotmail.fr", "hotmail.de",
  "live.com", "live.co.uk", "live.fr", "live.ca",
  "msn.com",
  "yahoo.com", "yahoo.co.uk", "yahoo.fr", "yahoo.ca", "yahoo.com.au",
  "icloud.com", "me.com", "mac.com",
  "aol.com", "aim.com",
  "protonmail.com", "proton.me",
  "mail.com", "inbox.com", "zoho.com",
]);

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
    private mail: MailService,
    private auditLog: AuditLogService,
    private notifications: NotificationsService,
    private uploads: UploadsService,
    private institutions: InstitutionsService,
    private exams: ExamsService,
  ) {}

  async register(dto: RegisterDto, ipAddress?: string) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });

    if (existing) {
      throw new ConflictException("An account with this email already exists");
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const emailDomain = dto.email.toLowerCase().split("@")[1] ?? "";
    const skipVerification = !FREE_EMAIL_DOMAINS.has(emailDomain);

    const emailVerifyToken = skipVerification ? null : randomBytes(32).toString("hex");
    const emailVerifyTokenExpiresAt = skipVerification ? null : new Date(Date.now() + 48 * 60 * 60 * 1000);

    const paiId = `PAII-${Math.floor(10000000 + Math.random() * 90000000)}`;

    const isSalesRep = dto.role === "sales_rep";
    const isProfessor = dto.role === "professor";
    const referralCode = isSalesRep
      ? randomBytes(4).toString("hex").toUpperCase()
      : undefined;

    const user = await this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase(),
        password_hash: passwordHash,
        email_verified: skipVerification,
        email_verify_token: emailVerifyToken,
        email_verify_token_expires_at: emailVerifyTokenExpiresAt,
        role: isSalesRep ? ("sales_rep" as any) : isProfessor ? ("professor" as any) : undefined,
        // Professor applications need manual admin review before they can log
        // in and touch course content/grades — reuses the existing is_active
        // gate (login already blocks on it) rather than adding new state.
        is_active: isProfessor ? false : undefined,
        profile: {
          create: {
            first_name: dto.first_name,
            last_name: dto.last_name,
            display_name: `${dto.first_name} ${dto.last_name}`,
            pai_id: paiId,
            ...(dto.phone ? { phone: dto.phone } : {}),
            ...(dto.country ? { country: dto.country } : {}),
            ...(dto.date_of_birth ? { date_of_birth: new Date(dto.date_of_birth) } : {}),
          },
        },
        ...(isSalesRep
          ? {
              affiliate_profile: {
                create: {
                  referral_code: referralCode!,
                  status: "pending",
                },
              },
            }
          : {}),
      },
      include: { profile: true },
    });

    this.logger.log(`New user registered: ${user.email} (role: ${isSalesRep ? "sales_rep" : isProfessor ? "professor" : "student"}, verified: ${skipVerification})`);

    // Wire up affiliate lead immediately for any referred registration —
    // only for a currently-approved affiliate, so a suspended/pending rep's
    // old shared links stop generating new leads.
    if (!isSalesRep && dto.referral_code) {
      const affiliateProfile = await this.prisma.affiliateProfile.findFirst({
        where: { referral_code: dto.referral_code, status: "approved" },
      });
      if (affiliateProfile) {
        const name = `${dto.first_name} ${dto.last_name}`.trim();
        await this.prisma.affiliateLead.create({
          data: {
            affiliate_id: affiliateProfile.id,
            user_id: user.id,
            email: user.email,
            name: name || undefined,
            status: "registered" as any,
          },
        });
        await this.prisma.affiliateInvite.updateMany({
          where: { affiliate_id: affiliateProfile.id, email: user.email, status: "pending" as any },
          data: { status: "registered" as any },
        });
        this.notifyAffiliateNewLead(affiliateProfile.id, name || user.email).catch(() => {});
      }
    }

    // Auto-grant institutional student membership when the registration
    // email matches a verified InstitutionDomain — mirrors spec section 7
    // exactly (domain match ⇒ auto-active membership, no invite needed).
    // Students only: professor institution membership is always invite-based
    // (see InstitutionsService.inviteProfessor), never auto-granted by domain.
    if (!isSalesRep && !isProfessor && emailDomain) {
      const matchedDomain = await this.prisma.institutionDomain.findUnique({
        where: { domain: emailDomain },
        include: { institution: { select: { status: true, has_access_pass: true } } },
      });
      if (matchedDomain) {
        // Soft check only — a suspended institution never blocks the
        // registration itself (the student still gets a normal PAII
        // account), it just doesn't get auto-linked to the institution.
        if (matchedDomain.institution.status === "active") {
          await this.prisma.institutionMembership.upsert({
            where: { user_id_institution_id: { user_id: user.id, institution_id: matchedDomain.institution_id } },
            create: { user_id: user.id, institution_id: matchedDomain.institution_id, role: "student", status: "active" },
            update: {},
          });
          await this.auditLog.log({ userId: user.id, action: "institution.student_joined", entityType: "Institution", entityId: matchedDomain.institution_id, newValue: { email: user.email, via: "domain_match" } });
          // Best-effort — Access Pass may not be enabled, or seats may be
          // exhausted; either way that never blocks the membership itself,
          // it just means no seat is consumed on their behalf.
          if (matchedDomain.institution.has_access_pass) {
            await this.institutions.consumeSeatIfAvailable(matchedDomain.institution_id, user.id, "domain");
          }
        } else {
          this.logger.warn(`Institution ${matchedDomain.institution_id} is suspended — ${user.email} registered without institution membership`);
        }
      }
    }

    if (!skipVerification) {
      const verifyBaseUrl = this.getBaseUrlForRole(isSalesRep ? "sales_rep" : isProfessor ? "professor" : "student");
      await this.mail.sendVerificationEmail(user.email, dto.first_name, emailVerifyToken!, verifyBaseUrl);
    }

    return {
      user: this.sanitizeUser(user),
      message: isSalesRep || isProfessor
        ? "Application submitted! Your account will be reviewed and approved by our team."
        : skipVerification
          ? "Account created successfully. You can now log in."
          : "Account created. Please verify your email to continue.",
    };
  }

  // Shared by both places a referred registration creates an AffiliateLead
  // (the primary path in register(), and the post-verification fallback in
  // login()) so the affiliate always hears about a new lead exactly once,
  // regardless of which path actually created the row.
  private async notifyAffiliateNewLead(affiliateProfileId: string, leadName: string) {
    const affiliateUser = await this.prisma.user.findUnique({
      where: { id: (await this.prisma.affiliateProfile.findUnique({ where: { id: affiliateProfileId }, select: { user_id: true } }))?.user_id },
      select: { email: true, profile: { select: { first_name: true } } },
    });
    if (!affiliateUser) return;
    await this.mail.sendAffiliateNewLead({
      to: affiliateUser.email, firstName: affiliateUser.profile?.first_name ?? "there", leadName,
    });
  }

  async login(dto: LoginDto, ipAddress?: string, userAgent?: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      include: { profile: true, affiliate_profile: true, organization_admin: { include: { organization: true } } },
    });

    if (!user) {
      throw new UnauthorizedException("Invalid credentials");
    }

    if (!user.is_active) {
      // Distinguish "never approved yet" (professor application awaiting
      // review) from "was active, later disabled" using last_login_at as a
      // signal — a pending applicant has never logged in at all.
      if (user.role === ("professor" as any) && !user.last_login_at) {
        throw new UnauthorizedException("Your professor application is still under review. We'll email you once it's approved.");
      }
      throw new UnauthorizedException("Account has been deactivated");
    }

    if (!user.email_verified) {
      throw new UnauthorizedException("Please verify your email before logging in");
    }

    if (user.locked_until && user.locked_until > new Date()) {
      const minutesLeft = Math.ceil((user.locked_until.getTime() - Date.now()) / 60000);
      throw new UnauthorizedException(`Too many failed login attempts. Try again in ${minutesLeft} minute${minutesLeft !== 1 ? "s" : ""}.`);
    }

    const passwordValid = await bcrypt.compare(dto.password, user.password_hash);
    if (!passwordValid) {
      const attempts = user.failed_login_attempts + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failed_login_attempts: attempts,
          locked_until: attempts >= MAX_FAILED_LOGIN_ATTEMPTS ? new Date(Date.now() + LOCKOUT_DURATION_MS) : null,
        },
      });
      throw new UnauthorizedException("Invalid credentials");
    }

    // A correct password proves this wasn't an attacker guessing — clear any
    // accumulated failures so a legitimate user who mistyped a few times
    // isn't left locked out right after getting in.
    if (user.failed_login_attempts > 0 || user.locked_until) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failed_login_attempts: 0, locked_until: null },
      });
    }

    // First login after an institution admin's invite (owner/professor
    // provisioned via requirePasswordReset) — flip to active now that
    // they've actually set a password and signed in. Fetched before the
    // update so we know exactly which institutions this login just joined
    // (updateMany itself only returns a count, not the affected rows).
    const justJoined = await this.prisma.institutionMembership.findMany({
      where: { user_id: user.id, status: "invited" },
      select: { institution_id: true },
    });
    if (justJoined.length > 0) {
      await this.prisma.institutionMembership.updateMany({
        where: { user_id: user.id, status: "invited" },
        data: { status: "active" },
      });
      const name = user.profile ? `${user.profile.first_name} ${user.profile.last_name}`.trim() : user.email;
      for (const { institution_id } of justJoined) {
        const [institution, recipients] = await Promise.all([
          this.prisma.institution.findUnique({ where: { id: institution_id }, select: { name: true } }),
          this.prisma.institutionMembership.findMany({ where: { institution_id, role: { in: ["owner", "admin"] }, status: "active", user_id: { not: user.id } }, select: { user_id: true } }),
        ]);
        if (!institution) continue;
        for (const r of recipients) {
          await this.notifications.create(
            r.user_id, "institution_invite_accepted",
            "New team member joined",
            `${name} (${user.email}) accepted your invite and joined ${institution.name}.`,
          ).catch(() => {});
        }
      }
    }

    // MFA-enabled accounts don't get real tokens from a password alone —
    // they get a short-lived challenge token that only POST /auth/mfa/verify-login
    // can redeem, and only with a valid TOTP or backup code. Everything
    // above this (password check, invite-acceptance, deactivation checks)
    // already happened, so the challenge step is purely the second factor.
    if (user.mfa_enabled) {
      const jti = uuidv4();
      const mfa_challenge_token = this.jwtService.sign(
        { sub: user.id, type: "mfa_challenge", jti },
        { secret: this.config.get<string>("jwt.accessSecret"), expiresIn: "5m" as any },
      );
      return { mfa_required: true, mfa_challenge_token };
    }

    const tokens = await this.generateTokenPair(user.id, user.email, user.role, ipAddress, userAgent, dto.device_info);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { last_login_at: new Date() },
    });

    // Advance lead status from registered → logged_in on first login
    if (user.role === "student" as any || user.role === "professor" as any) {
      const ap = await this.prisma.affiliateProfile.findFirst({
        where: { leads: { some: { email: user.email, status: "registered" as any } } },
        select: { id: true },
      });
      if (ap) {
        await this.prisma.affiliateLead.updateMany({
          where: { affiliate_id: ap.id, email: user.email, status: "registered" as any },
          data: { status: "logged_in" as any },
        });
      }
    }

    this.logger.log(`User logged in: ${user.email}`);

    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  // Starts MFA enrollment — generates a secret and stores it (encrypted),
  // but deliberately does NOT set mfa_enabled yet. A user who starts setup
  // and never completes it (closes the tab, scans the QR but never enters
  // a code) stays logged in exactly as before; nothing about their login
  // changes until confirmMfaSetup proves they can actually produce a valid
  // code with it. Calling this again before confirming just regenerates
  // the pending secret — safe, since nothing downstream trusts it yet.
  async generateMfaSetup(userId: string): Promise<{ secret: string; qr_uri: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");
    const secret = generateTotpSecretBase32();
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfa_secret: encryptSettingValue(secret) },
    });
    return { secret, qr_uri: generateTotpUri(secret, user.email) };
  }

  // Completes MFA enrollment. Only this method is allowed to flip
  // mfa_enabled to true, and only after the caller proves the secret they
  // were given actually works — never on the strength of the secret
  // existing alone.
  async confirmMfaSetup(userId: string, code: string): Promise<{ backup_codes: string[] }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.mfa_secret) throw new BadRequestException("No MFA setup in progress — call /auth/mfa/setup first");
    const secret = decryptSettingValue(user.mfa_secret);
    if (!verifyTotpCode(secret, code)) throw new UnauthorizedException("Invalid verification code");

    const backupCodes = generateBackupCodes();
    const hashedCodes = await Promise.all(backupCodes.map((c) => bcrypt.hash(c, BCRYPT_ROUNDS)));
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfa_enabled: true, mfa_backup_codes: hashedCodes },
    });
    this.logger.log(`MFA enabled: ${user.email}`);
    // Shown exactly once — there is no way to retrieve these again later,
    // by design, the same as any other backup-code scheme.
    return { backup_codes: backupCodes };
  }

  // Redeems the short-lived challenge token from login() for a real token
  // pair, after checking a TOTP code or an unused backup code. A matched
  // backup code is removed from the array so it can't be reused — the
  // defining property of a *one-time* backup code.
  async verifyMfaLogin(challengeToken: string, code: string, ipAddress?: string, userAgent?: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(challengeToken, { secret: this.config.get<string>("jwt.accessSecret") });
    } catch {
      throw new UnauthorizedException("Invalid or expired MFA challenge — please log in again");
    }
    if (payload.type !== "mfa_challenge" || !payload.jti) throw new UnauthorizedException("Invalid challenge token");
    await this.consumeTicketOnce(payload.jti, new Date((payload.exp ?? 0) * 1000));

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, include: { profile: true } });
    if (!user || !user.is_active || !user.mfa_enabled || !user.mfa_secret) {
      throw new UnauthorizedException("MFA is not active for this account");
    }

    const secret = decryptSettingValue(user.mfa_secret);
    const cleanCode = code.replace(/\s/g, "");
    let usedBackupCode = false;

    if (!verifyTotpCode(secret, cleanCode)) {
      // Not a valid TOTP code right now — check it against the remaining
      // unused backup codes instead of failing outright.
      let matchedIndex = -1;
      for (let i = 0; i < user.mfa_backup_codes.length; i++) {
        if (await bcrypt.compare(cleanCode.toUpperCase(), user.mfa_backup_codes[i])) { matchedIndex = i; break; }
      }
      if (matchedIndex === -1) throw new UnauthorizedException("Invalid verification code");
      usedBackupCode = true;
      const remaining = [...user.mfa_backup_codes];
      remaining.splice(matchedIndex, 1);
      await this.prisma.user.update({ where: { id: user.id }, data: { mfa_backup_codes: remaining } });
    }

    const tokens = await this.generateTokenPair(user.id, user.email, user.role, ipAddress, userAgent);
    await this.prisma.user.update({ where: { id: user.id }, data: { last_login_at: new Date() } });
    this.logger.log(`MFA login completed: ${user.email}${usedBackupCode ? " (via backup code)" : ""}`);
    return {
      user: this.sanitizeUser(user),
      backup_code_used: usedBackupCode,
      ...tokens,
    };
  }

  // Requires the current password again — disabling MFA is itself a
  // security-sensitive action and shouldn't be doable from a bare
  // already-authenticated session alone (e.g. a stolen, still-valid
  // access token) without re-proving the password.
  async disableMfa(userId: string, password: string): Promise<{ disabled: true }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");
    const passwordValid = await bcrypt.compare(password, user.password_hash);
    if (!passwordValid) throw new UnauthorizedException("Incorrect password");
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfa_enabled: false, mfa_secret: null, mfa_backup_codes: [] },
    });
    this.logger.log(`MFA disabled: ${user.email}`);
    return { disabled: true };
  }

  async refreshTokens(refreshToken: string, ipAddress?: string, userAgent?: string) {
    let payload: JwtPayload;
    try {
      payload = this.jwtService.verify<JwtPayload>(refreshToken, {
        secret: this.config.get<string>("jwt.refreshSecret"),
      });
    } catch {
      throw new UnauthorizedException("Invalid or expired refresh token");
    }

    const tokenHash = this.hashToken(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { token_hash: tokenHash },
    });

    if (!stored || stored.is_revoked || stored.expires_at < new Date()) {
      // Potential token reuse — revoke all tokens for this user (security measure)
      if (stored && stored.is_revoked) {
        await this.prisma.refreshToken.updateMany({
          where: { user_id: payload.sub, is_revoked: false },
          data: { is_revoked: true },
        });
        throw new UnauthorizedException("Token reuse detected. Please log in again.");
      }
      throw new UnauthorizedException("Refresh token not found or expired");
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, is_active: true },
    });

    if (!user || !user.is_active) {
      throw new UnauthorizedException("Account not found or deactivated");
    }

    // Revoke old token and create new token pair atomically
    const newRefreshToken = this.jwtService.sign(
      { sub: user.id, email: user.email, role: user.role, jti: uuidv4() } as JwtPayload,
      { secret: this.config.get<string>("jwt.refreshSecret"), expiresIn: this.config.get("jwt.refreshExpiry", "7d") as any },
    );
    const newAccessToken = this.jwtService.sign(
      { sub: user.id, email: user.email, role: user.role } as JwtPayload,
      { secret: this.config.get<string>("jwt.accessSecret"), expiresIn: this.config.get("jwt.accessExpiry", "15m") as any },
    );
    const newTokenHash = this.hashToken(newRefreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await this.prisma.$transaction([
      this.prisma.refreshToken.update({ where: { id: stored.id }, data: { is_revoked: true } }),
      this.prisma.refreshToken.create({
        data: { user_id: user.id, token_hash: newTokenHash, ip_address: ipAddress, device_info: userAgent, expires_at: expiresAt },
      }),
    ]);

    return { access_token: newAccessToken, refresh_token: newRefreshToken };
  }

  async logout(userId: string, refreshToken?: string) {
    if (refreshToken) {
      const tokenHash = this.hashToken(refreshToken);
      await this.prisma.refreshToken.updateMany({
        where: { token_hash: tokenHash, user_id: userId },
        data: { is_revoked: true },
      });
    } else {
      // Revoke all refresh tokens (logout from all devices)
      await this.prisma.refreshToken.updateMany({
        where: { user_id: userId, is_revoked: false },
        data: { is_revoked: true },
      });
    }
    return { message: "Logged out successfully" };
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: { profile: true, affiliate_profile: true },
    });

    // Always return success to prevent user enumeration
    if (!user) return { message: "If that email is registered, you will receive a reset link." };

    const token = randomBytes(32).toString("hex");
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await this.prisma.passwordReset.create({
      data: { user_id: user.id, token_hash: tokenHash, expires_at: expiresAt },
    });

    const resetBaseUrl = this.getBaseUrlForRole(user.role);

    await this.mail.sendPasswordResetEmail(user.email, user.profile?.first_name ?? "there", token, resetBaseUrl);

    return { message: "If that email is registered, you will receive a reset link." };
  }

  async resetPassword(token: string, newPassword: string) {
    const tokenHash = this.hashToken(token);
    const reset = await this.prisma.passwordReset.findUnique({
      where: { token_hash: tokenHash },
    });

    if (!reset || reset.used_at || reset.expires_at < new Date()) {
      throw new BadRequestException("Invalid or expired reset token");
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: reset.user_id },
        data: { password_hash: passwordHash },
      }),
      this.prisma.passwordReset.update({
        where: { id: reset.id },
        data: { used_at: new Date() },
      }),
      // Revoke all refresh tokens on password reset
      this.prisma.refreshToken.updateMany({
        where: { user_id: reset.user_id, is_revoked: false },
        data: { is_revoked: true },
      }),
    ]);

    return { message: "Password reset successfully. Please log in." };
  }

  async verifyEmail(token: string) {
    const user = await this.prisma.user.findFirst({
      where: { email_verify_token: token },
    });

    if (!user) throw new BadRequestException("Invalid verification token");
    if (user.email_verified) return { message: "Email already verified" };

    const expires = (user as any).email_verify_token_expires_at;
    if (expires && new Date(expires) < new Date()) {
      throw new BadRequestException("Verification link has expired. Please request a new one.");
    }

    // Read pending_referral_code via raw SQL (fallback for users who registered before immediate-lead fix)
    let pendingReferralCode: string | null = null;
    try {
      const [refRow] = await this.prisma.$queryRawUnsafe<{ pending_referral_code: string | null }[]>(
        `SELECT pending_referral_code FROM lms.users WHERE id = $1`,
        user.id,
      );
      pendingReferralCode = refRow?.pending_referral_code ?? null;
    } catch {
      // Column may not exist in older DB versions; safe to ignore
    }

    await this.prisma.$executeRawUnsafe(
      `UPDATE lms.users SET email_verified = true, email_verify_token = NULL,
       email_verify_token_expires_at = NULL WHERE id = $1`,
      user.id,
    );

    // Fallback: create lead if not already created during registration
    if (pendingReferralCode) {
      const affiliateProfile = await this.prisma.affiliateProfile.findFirst({
        where: { referral_code: pendingReferralCode, status: "approved" },
      });
      if (affiliateProfile) {
        const existing = await this.prisma.affiliateLead.findFirst({
          where: { affiliate_id: affiliateProfile.id, email: user.email },
        });
        if (!existing) {
          const userProfile = await this.prisma.profile.findUnique({ where: { user_id: user.id } });
          const name = userProfile
            ? `${userProfile.first_name ?? ""} ${userProfile.last_name ?? ""}`.trim()
            : undefined;
          await this.prisma.affiliateLead.create({
            data: {
              affiliate_id: affiliateProfile.id,
              user_id: user.id,
              email: user.email,
              name: name || undefined,
              status: "registered" as any,
            },
          });
          await this.prisma.affiliateInvite.updateMany({
            where: { affiliate_id: affiliateProfile.id, email: user.email, status: "pending" as any },
            data: { status: "registered" as any },
          });
          this.notifyAffiliateNewLead(affiliateProfile.id, name || user.email).catch(() => {});
        }
        // Clean up pending_referral_code
        try {
          await this.prisma.$executeRawUnsafe(
            `UPDATE lms.users SET pending_referral_code = NULL WHERE id = $1`,
            user.id,
          );
        } catch { /* ignore */ }
      }
    }

    return { message: "Email verified successfully" };
  }

  async resendVerificationEmail(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: { profile: true, affiliate_profile: true },
    });

    // Always return success to prevent user enumeration
    if (!user || user.email_verified) {
      return { message: "If that email is registered and unverified, a new email has been sent." };
    }

    const emailVerifyToken = randomBytes(32).toString("hex");
    const emailVerifyTokenExpiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { email_verify_token: emailVerifyToken, email_verify_token_expires_at: emailVerifyTokenExpiresAt } as any,
    });

    const verifyBaseUrl = this.getBaseUrlForRole(user.role);

    await this.mail.sendVerificationEmail(user.email, user.profile?.first_name ?? "there", emailVerifyToken, verifyBaseUrl);
    return { message: "If that email is registered and unverified, a new email has been sent." };
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, affiliate_profile: true, organization_admin: { include: { organization: true } } },
    });

    if (!user) throw new NotFoundException("User not found");
    const sanitized = this.sanitizeUser(user);

    if (user.role === "admin") {
      const rows = await this.prisma.$queryRawUnsafe<any[]>(
        `SELECT tabs FROM lms.admin_permissions WHERE user_id = $1`,
        userId,
      );
      return { ...sanitized, admin_tabs: rows[0]?.tabs ?? [] };
    }

    return sanitized;
  }

  async verifyExamLink(linkToken: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(linkToken, {
        secret: this.config.get<string>("jwt.accessSecret"),
      });
    } catch {
      throw new UnauthorizedException("Exam link is invalid or has expired");
    }
    if (payload.type !== "student_exam_link") throw new UnauthorizedException("Invalid link type");

    const booking = await (this.prisma as any).examBooking.findUnique({
      where: { id: payload.booking_id },
      include: {
        exam_session: true,
        enrollment: { include: { certification: true } },
        user: { include: { profile: true } },
      },
    });
    if (!booking || booking.status !== "confirmed") throw new NotFoundException("Booking not found or cancelled");

    const session = booking.exam_session;
    const now = new Date();
    const unlockAt = new Date(new Date(session.scheduled_at).getTime() - 5 * 60 * 1000);
    if (now < unlockAt) {
      const mins = Math.ceil((unlockAt.getTime() - now.getTime()) / 60000);
      throw new BadRequestException(`Exam link becomes active ${mins} minute(s) before the session starts`);
    }

    const enrollment = booking.enrollment;
    const cert = enrollment.certification;

    // Resume in-progress attempt if exists
    const existing = await this.prisma.examAttempt.findFirst({
      where: { enrollment_id: enrollment.id, status: "in_progress" },
    });
    if (existing) {
      // Resumed from this booking's link: make sure the session's live
      // proctoring view lists it.
      if (!existing.exam_session_id) {
        await this.prisma.examAttempt.update({ where: { id: existing.id }, data: { exam_session_id: session.id } }).catch(() => {});
      }
      const tokens = await this.generateTokenPair(booking.user.id, booking.user.email, booking.user.role);
      return { ...tokens, user: this.sanitizeUser(booking.user), attempt_id: existing.id };
    }

    // Create new attempt — if a published structured exam is attached to
    // this session, build a sectioned attempt for it instead of sampling
    // the flat certification-wide question bank. Falls back to the flat
    // pool below if the referenced exam is missing/unpublished, so a
    // misconfigured session doesn't lock students out entirely.
    if (session.structured_exam_id) {
      const structuredExam = await this.prisma.structuredExam.findFirst({
        where: { id: session.structured_exam_id, status: "published" },
        include: { sections: { include: { questions: { select: { id: true } } } } },
      });
      if (structuredExam) {
        const attempt = await this.exams.createStructuredAttempt(
          booking.user.id,
          enrollment.id,
          { paid_retakes: enrollment.paid_retakes, certification: { max_retakes_included: cert.max_retakes_included } },
          structuredExam,
          session.duration_minutes * 60,
          booking.extra_time_minutes ?? 0,
          session.id,
        );
        const tokens = await this.generateTokenPair(booking.user.id, booking.user.email, booking.user.role);
        return { ...tokens, user: this.sanitizeUser(booking.user), attempt_id: attempt.id };
      }
      this.logger.warn(
        `ExamSession ${session.id} has structured_exam_id ${session.structured_exam_id} set but it's missing/unpublished — falling back to the flat question bank for this join.`,
      );
    }

    const bankQuestions = await this.prisma.examBank.findMany({
      where: { certification_id: cert.id, is_active: true },
      take: cert.exam_questions_count,
      orderBy: { created_at: "asc" },
    });
    if (bankQuestions.length < cert.exam_questions_count) {
      throw new BadRequestException("Exam bank is not ready. Please contact support.");
    }

    const shuffled = [...bankQuestions].sort(() => Math.random() - 0.5).map(q => ({
      id: q.id, question_text: q.question_text, options: q.options, topic_tag: q.topic_tag,
    }));

    const attemptCount = await countCycleAttempts(this.prisma, enrollment.id);
    const extraTime = normalizeExtraTimeMinutes(booking.extra_time_minutes);
    const attempt = await this.prisma.examAttempt.create({
      data: {
        user_id: booking.user.id,
        enrollment_id: enrollment.id,
        attempt_number: attemptCount + 1,
        status: "in_progress",
        total_questions: shuffled.length,
        passing_score: cert.passing_score,
        // Session duration plus this candidate's approved extra time, if any.
        time_limit_seconds: attemptTimeLimitSeconds(session.duration_minutes * 60, extraTime),
        extra_time_minutes: extraTime,
        exam_session_id: session.id,
        answers: { questions: shuffled },
      },
    });

    const tokens = await this.generateTokenPair(booking.user.id, booking.user.email, booking.user.role);
    return { ...tokens, user: this.sanitizeUser(booking.user), attempt_id: attempt.id };
  }

  // Records that a short-lived ticket/token's `jti` has now been redeemed.
  // The unique constraint on ConsumedToken.jti is what actually enforces
  // single-use — two concurrent exchange attempts of the same ticket race
  // to insert, and only the first one's insert succeeds; the loser hits a
  // P2002 unique-violation here and is treated as a replay.
  private async consumeTicketOnce(jti: string, expiresAt: Date) {
    try {
      await this.prisma.consumedToken.create({ data: { jti, expires_at: expiresAt } });
    } catch (err: any) {
      if (err.code === "P2002") throw new UnauthorizedException("This link has already been used");
      throw err;
    }
  }

  async generateExamToken(userId: string): Promise<{ exam_token: string }> {
    const jti = uuidv4();
    const payload = { sub: userId, type: "exam_otp", jti };
    const exam_token = this.jwtService.sign(payload, {
      secret: this.config.get<string>("jwt.accessSecret"),
      expiresIn: "5m" as any,
    });
    return { exam_token };
  }

  async exchangeExamToken(examToken: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(examToken, {
        secret: this.config.get<string>("jwt.accessSecret"),
      });
    } catch {
      throw new UnauthorizedException("Invalid or expired exam token");
    }
    if (payload.type !== "exam_otp") throw new UnauthorizedException("Invalid token type");
    if (!payload.jti) throw new UnauthorizedException("Invalid exam token");
    await this.consumeTicketOnce(payload.jti, new Date((payload.exp ?? 0) * 1000));

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { profile: true },
    });
    if (!user || !user.is_active) throw new UnauthorizedException("User not found or deactivated");

    const tokens = await this.generateTokenPair(user.id, user.email, user.role);
    return { ...tokens, user: this.sanitizeUser(user) };
  }

  // ── SSO ticket handoff ──────────────────────────────────────────────────────
  // Same "short-lived signed JWT" pattern as generateExamToken/
  // exchangeExamToken above, now also single-use via consumeTicketOnce (see
  // ConsumedToken in schema.prisma — these used to be replayable any number
  // of times within their validity window, since a stateless signed JWT has
  // nothing server-side to mark as spent). SsoService issues one of these
  // right after a successful OIDC callback, and AuthController's own
  // cross-app-ticket route issues one for an already-logged-in user handing
  // their session to another PAII app — either way, the receiving app
  // exchanges it for real tokens via this method so nothing long-lived ever
  // appears in a URL or browser history.
  async issueSsoTicket(userId: string): Promise<{ ticket: string }> {
    const jti = uuidv4();
    const ticket = this.jwtService.sign(
      { sub: userId, type: "sso_ticket", jti },
      { secret: this.config.get<string>("jwt.accessSecret"), expiresIn: "60s" as any },
    );
    return { ticket };
  }

  async exchangeSsoTicket(ticket: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(ticket, {
        secret: this.config.get<string>("jwt.accessSecret"),
      });
    } catch {
      throw new UnauthorizedException("Invalid or expired SSO ticket");
    }
    if (payload.type !== "sso_ticket") throw new UnauthorizedException("Invalid token type");
    if (!payload.jti) throw new UnauthorizedException("Invalid SSO ticket");
    await this.consumeTicketOnce(payload.jti, new Date((payload.exp ?? 0) * 1000));

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { profile: true },
    });
    if (!user || !user.is_active) throw new UnauthorizedException("User not found or deactivated");

    const tokens = await this.generateTokenPair(user.id, user.email, user.role);
    this.logger.log(`SSO login completed: ${user.email}`);
    return { ...tokens, user: this.sanitizeUser(user) };
  }

  async generateStructuredExamPreviewLink(examId: string): Promise<{ preview_url: string }> {
    const exam = await this.prisma.structuredExam.findUnique({
      where: { id: examId },
      select: { id: true },
    });
    if (!exam) throw new NotFoundException("Structured exam not found");

    const token = this.jwtService.sign(
      { type: "admin_structured_exam_preview", exam_id: examId, jti: uuidv4() },
      { secret: this.config.get<string>("jwt.accessSecret"), expiresIn: "4h" as any },
    );

    const paiiexamsUrl = this.config.get("PAIIEXAMS_URL", "https://exams.paii.ca");
    return { preview_url: `${paiiexamsUrl}/preview?token=${token}` };
  }

  async verifyPreviewLink(previewToken: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(previewToken, {
        secret: this.config.get<string>("jwt.accessSecret"),
      });
    } catch {
      throw new UnauthorizedException("Preview link is invalid or has expired");
    }
    if (!payload.jti) throw new UnauthorizedException("Invalid preview link");
    await this.consumeTicketOnce(payload.jti, new Date((payload.exp ?? 0) * 1000));

    // Direct structured-exam preview (no session required)
    if (payload.type === "admin_structured_exam_preview") {
      const exam = await this.prisma.structuredExam.findUnique({
        where: { id: payload.exam_id },
        include: {
          certification: { select: { id: true, title: true, acronym: true, exam_questions_count: true, passing_score: true, exam_duration_minutes: true } },
          sections: {
            orderBy: { sort_order: "asc" },
            include: {
              questions: {
                orderBy: { sort_order: "asc" },
                include: { options: { orderBy: { sort_order: "asc" } } },
              },
              instruction_pages: { orderBy: { sort_order: "asc" } },
            },
          },
        },
      });
      if (!exam) throw new NotFoundException("Structured exam not found");

      const sectionData = exam.sections.map((s: any) => ({
        id: s.id,
        title: s.title,
        description: s.description ?? null,
        time_limit_minutes: s.time_limit_minutes ?? null,
        questions: [...s.questions].sort(() => Math.random() - 0.5).map((q: any) => ({
          id: q.id, type: q.type, question_text: q.question_text, points: q.points,
          options: q.options.map((o: any) => ({ id: o.id, text: o.text, sort_order: o.sort_order, match_text: o.match_text })),
          metadata: q.metadata,
        })),
      }));

      const instructions = exam.sections.flatMap((s: any) =>
        (s.instruction_pages ?? []).map((p: any) => ({ id: p.id, title: p.title ?? null, content: p.content, section_title: s.title }))
      );

      return {
        is_admin_preview: true,
        session: {
          id: `preview-${exam.id}`,
          title: `Preview: ${exam.title}`,
          scheduled_at: new Date().toISOString(),
          duration_minutes: exam.certification?.exam_duration_minutes ?? 90,
        },
        certification: exam.certification,
        sections: sectionData,
        questions: sectionData.flatMap((s) => s.questions),
        instructions,
      };
    }

    if (payload.type !== "admin_exam_preview") throw new UnauthorizedException("Invalid link type");

    const session = await (this.prisma as any).examSession.findUnique({
      where: { id: payload.session_id },
      include: {
        certification: { select: { id: true, title: true, acronym: true, exam_questions_count: true, passing_score: true, exam_duration_minutes: true } },
        structured_exam: {
          include: {
            sections: {
              orderBy: { sort_order: "asc" },
              include: {
                questions: {
                  orderBy: { sort_order: "asc" },
                  include: { options: { orderBy: { sort_order: "asc" } } },
                },
                instruction_pages: { orderBy: { sort_order: "asc" } },
              },
            },
          },
        },
      },
    });
    if (!session) throw new NotFoundException("Session not found");

    const sections: any[] = session.structured_exam?.sections ?? [];

    // Build per-section data, shuffling questions within each section
    const sectionData = sections.map((s: any) => {
      const shuffledQs = [...s.questions]
        .sort(() => Math.random() - 0.5)
        .map((q: any) => ({
          id: q.id,
          type: q.type,
          question_text: q.question_text,
          points: q.points,
          options: q.options.map((o: any) => ({ id: o.id, text: o.text, sort_order: o.sort_order, match_text: o.match_text })),
          metadata: q.metadata,
        }));
      return {
        id: s.id,
        title: s.title,
        description: s.description ?? null,
        time_limit_minutes: s.time_limit_minutes ?? null,
        questions: shuffledQs,
      };
    });

    // Flat question list kept for backward compat
    const allQuestions = sectionData.flatMap((s) => s.questions);

    const instructions = sections.flatMap((s: any) =>
      (s.instruction_pages ?? []).map((p: any) => ({
        id: p.id,
        title: p.title ?? null,
        content: p.content,
        section_title: s.title,
      }))
    );

    return {
      is_admin_preview: false,
      session: {
        id: session.id,
        title: session.title,
        scheduled_at: session.scheduled_at,
        duration_minutes: session.duration_minutes,
      },
      certification: session.certification,
      sections: sectionData,
      questions: allQuestions,
      instructions,
    };
  }

  async saveStudentPhoto(previewToken: string, imageBase64: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(previewToken, {
        secret: this.config.get<string>("jwt.accessSecret"),
      });
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }

    const sessionId: string = payload.session_id ?? payload.sub ?? "unknown";
    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");
    const filename = `${sessionId}_${Date.now()}.jpg`;

    if (await this.uploads.isS3Configured()) {
      const url = await this.uploads.uploadBufferServerSide(buffer, filename, "image/jpeg", PURPOSE_FOLDERS.proctoring_snapshot);
      this.logger.log(`Student photo saved: ${filename}`);
      return { saved: true, filename, path: url };
    }

    // Production never writes proctoring photos to the container's disk: Render
    // wipes it on every deploy, so the photo would be lost before anyone could
    // review it. The exam app treats a failed save as non-blocking, so the
    // student can still sit the exam; the error is logged for admins.
    if (!isLocalDiskAllowed()) {
      this.logger.error(`Student photo not saved for session ${sessionId}: file storage is not configured.`);
      throw storageNotConfiguredError();
    }

    // Development only.
    const photosDir = path.join(process.cwd(), "students-photos");
    if (!fs.existsSync(photosDir)) {
      fs.mkdirSync(photosDir, { recursive: true });
    }

    const filepath = path.join(photosDir, filename);
    fs.writeFileSync(filepath, buffer);

    this.logger.log(`Student photo saved: ${filename}`);
    return { saved: true, filename, path: filepath };
  }

  // Proctoring photos are biometric data with no business need to exist past the exam
  // window. STUDENT_PHOTO_RETENTION_DAYS defaults to 30 as a placeholder — confirm the
  // real retention period with legal/compliance (PIPEDA governs this for a Canada-based
  // institute) and set the env var accordingly.
  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async purgeExpiredStudentPhotos() {
    const retentionDays = Number(this.config.get("STUDENT_PHOTO_RETENTION_DAYS", 30));
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;

    if (await this.uploads.isS3Configured()) {
      const deleted = await this.uploads.deleteObjectsOlderThan(`${PURPOSE_FOLDERS.proctoring_snapshot}/`, new Date(cutoff));
      if (deleted > 0) {
        this.logger.log(`Purged ${deleted} student proctoring photo(s) older than ${retentionDays} days from S3`);
      }
    }

    const photosDir = path.join(process.cwd(), "students-photos");
    if (!fs.existsSync(photosDir)) return;

    let deleted = 0;
    for (const filename of fs.readdirSync(photosDir)) {
      const filepath = path.join(photosDir, filename);
      const stat = fs.statSync(filepath);
      if (stat.mtimeMs < cutoff) {
        fs.unlinkSync(filepath);
        deleted++;
      }
    }
    if (deleted > 0) {
      this.logger.log(`Purged ${deleted} student proctoring photo(s) older than ${retentionDays} days from local disk`);
    }
  }

  // Expired refresh tokens and password-reset links can never be used again,
  // but nothing removed them, so the tables only grew (Dec 20, 2026: 2,158 of
  // 2,484 refresh tokens were expired). Keep a day's grace so a token that
  // expired moments ago still reads as "expired", not "unknown", in logs.
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async purgeExpiredTokens() {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [refresh, resets] = await Promise.all([
      this.prisma.refreshToken.deleteMany({ where: { expires_at: { lt: cutoff } } }),
      this.prisma.passwordReset.deleteMany({ where: { expires_at: { lt: cutoff } } }),
    ]);
    if (refresh.count > 0 || resets.count > 0) {
      this.logger.log(`Purged ${refresh.count} expired refresh token(s) and ${resets.count} expired password reset(s)`);
    }
  }

  // ─────────────────────────────────────────────
  // Private helpers
  // ─────────────────────────────────────────────

  private async generateTokenPair(
    userId: string,
    email: string,
    role: string,
    ipAddress?: string,
    userAgent?: string,
    deviceInfo?: string,
  ) {
    const accessToken = this.jwtService.sign({ sub: userId, email, role } as JwtPayload, {
      secret: this.config.get<string>("jwt.accessSecret"),
      expiresIn: this.config.get("jwt.accessExpiry", "15m") as any,
    });

    // jti ensures concurrent token generations for the same user never collide
    // on the refresh_token table's unique token_hash constraint (same payload +
    // same-second iat would otherwise sign to the byte-identical JWT).
    const refreshToken = this.jwtService.sign({ sub: userId, email, role, jti: uuidv4() } as JwtPayload, {
      secret: this.config.get<string>("jwt.refreshSecret"),
      expiresIn: this.config.get("jwt.refreshExpiry", "7d") as any,
    });

    const tokenHash = this.hashToken(refreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7d

    await this.prisma.refreshToken.create({
      data: {
        user_id: userId,
        token_hash: tokenHash,
        ip_address: ipAddress,
        device_info: deviceInfo || userAgent,
        expires_at: expiresAt,
      },
    });

    return { access_token: accessToken, refresh_token: refreshToken };
  }

  private getBaseUrlForRole(role: string): string | undefined {
    switch (role) {
      case "sales_rep":   return this.config.get<string>("AFFILIATE_URL",  "https://sales.paii.ca");
      case "admin":
      case "super_admin": return this.config.get<string>("ADMIN_URL",      "https://admin.paii.ca");
      case "professor":   return this.config.get<string>("PROFESSOR_URL",  "https://professors.paii.ca");
      default:            return undefined; // students fall back to FRONTEND_URL in mail.service
    }
  }

  private hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private sanitizeUser(user: any) {
    const {
      password_hash, email_verify_token, email_verify_token_expires_at,
      email_change_token_hash, email_change_expires_at, pending_email,
      pending_referral_code, affiliate_profile, organization_admin,
      mfa_secret, mfa_backup_codes, ...safe
    } = user;

    // A user can hold both an affiliate_profile (sales rep) and an
    // organization_admin link at once — these used to be mutually exclusive
    // early-returns, so a dual-role account's organization_id silently
    // vanished from the response whenever affiliate_profile was checked
    // first, tripping org-portal's "not linked to an organization" guard
    // even though the account genuinely was linked. Merge both instead.
    if (affiliate_profile || organization_admin) {
      const flattened: any = {
        ...safe,
        first_name: user.profile?.first_name ?? null,
        last_name: user.profile?.last_name ?? null,
        phone: user.profile?.phone ?? null,
        avatar_url: user.profile?.avatar_url ?? null,
      };
      if (affiliate_profile) {
        flattened.status = affiliate_profile.status;
        flattened.referral_code = affiliate_profile.referral_code;
        flattened.commission_rate = Number(affiliate_profile.commission_rate);
        flattened.payout_method = affiliate_profile.payout_method ?? null;
        flattened.payout_details = affiliate_profile.payout_details ?? null;
      }
      // Flatten organization_admin fields for corporate/group account admins
      // (org-portal's AuthGuard gates on organization_id being present here).
      if (organization_admin) {
        flattened.organization_id = organization_admin.organization_id;
        flattened.organization_name = organization_admin.organization?.name ?? null;
      }
      return flattened;
    }

    return safe;
  }
}
