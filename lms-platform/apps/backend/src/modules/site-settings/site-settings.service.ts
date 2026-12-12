import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { encryptSettingValue, decryptSettingValue } from "../../common/utils/settings-crypto";

const PUBLIC_KEYS = [
  "site_title", "site_description", "favicon_url", "site_logo_url", "logo_height", "google_analytics_id", "lead_popup_pages",
  // Certificate design — centrally control logo/seal/signature/template for
  // every certificate (accredited certification, program, course-completion)
  // instead of duplicating them per row. A per-Certification/Program
  // marketing_meta.certificate_template_html, when set, still overrides
  // certificate_default_template_html for that one credential.
  "certificate_logo_url", "certificate_seal_url",
  "certificate_signatory_name", "certificate_signatory_full_title", "certificate_signatory_role",
  "certificate_default_template_html",
  // Billing identity shown on student-facing receipt/invoice PDFs (see
  // PaymentsService.getOrderDetail). Address/tax ID are deliberately left
  // blank until an admin sets real registered values — never fabricated.
  "billing_company_name", "billing_support_email", "billing_company_address", "billing_tax_id",
];
// Text-facing site_settings keys with per-locale sibling keys — `${key}_${locale}`
// (not a schema change, SiteSetting is a plain key-value table) — that overlay
// their English counterpart when a translated value has actually been set for
// the requested locale. Works for any enabled language, not just Arabic.
const LOCALIZABLE_SETTING_KEYS = ["site_title", "site_description"];

// Live Stripe/Resend/S3/etc credentials — never safe to hand back in full,
// even to a logged-in admin. getApiSettings()/getPaymentSettings() already
// mask these; getAll() (consumed by unrelated pages like the certificate
// template and email template editors, which never read these keys) must
// mask them too, since it was otherwise a second, unmasked path to the same
// secrets with no narrower role requirement.
const SENSITIVE_SETTING_KEYS = [
  "resend_api_key", "s3_access_key_id", "s3_secret_access_key", "e2b_api_key",
  "stripe_secret_key", "stripe_webhook_secret",
];

@Injectable()
export class SiteSettingsService {
  constructor(private prisma: PrismaService) {}

  async getPublic(lang?: string): Promise<Record<string, string>> {
    const settings = await this.prisma.siteSetting.findMany({
      where: { key: { in: PUBLIC_KEYS } },
    });
    const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
    if (lang && lang !== "en") {
      const localeKeys = LOCALIZABLE_SETTING_KEYS.map((k) => `${k}_${lang}`);
      const localized = await this.prisma.siteSetting.findMany({ where: { key: { in: localeKeys } } });
      const localizedMap = Object.fromEntries(localized.map((s) => [s.key, s.value]));
      for (const key of LOCALIZABLE_SETTING_KEYS) {
        const v = localizedMap[`${key}_${lang}`];
        if (v?.trim()) map[key] = v;
      }
    }
    return map;
  }

  // Used internally by MailService/PaymentsService/AiService/LabsService/
  // RevenueService to resolve the REAL working credentials needed to
  // actually send mail, charge cards, etc. — must never mask anything.
  async getAll(): Promise<Record<string, string>> {
    const settings = await this.prisma.siteSetting.findMany();
    return Object.fromEntries(settings.map((s) => [
      s.key,
      SENSITIVE_SETTING_KEYS.includes(s.key) ? decryptSettingValue(s.value) : s.value,
    ]));
  }

  // What the admin `GET /site-settings` controller route actually returns —
  // same data as getAll(), but with live secrets redacted. Several admin
  // pages (certificate template, email templates, general settings) read
  // this bare endpoint for ordinary branding/config keys and never needed
  // the secrets that were riding along in the same unmasked payload.
  async getAllForAdmin(): Promise<Record<string, string>> {
    const all = await this.getAll();
    for (const key of SENSITIVE_SETTING_KEYS) {
      if (key in all) all[key] = "";
    }
    return all;
  }

  async upsert(key: string, value: string) {
    const stored = SENSITIVE_SETTING_KEYS.includes(key) ? encryptSettingValue(value) : value;
    return this.prisma.siteSetting.upsert({
      where: { key },
      create: { key, value: stored },
      update: { value: stored },
    });
  }

  async upsertMany(data: Record<string, unknown>) {
    // `value` is a required String column — callers occasionally send a number
    // (e.g. logo_height) or boolean, which Prisma rejects outright rather than
    // coercing, so normalize everything to a string here.
    const ops = Object.entries(data).map(([key, value]) => {
      const str = String(value);
      const stored = SENSITIVE_SETTING_KEYS.includes(key) ? encryptSettingValue(str) : str;
      return this.prisma.siteSetting.upsert({
        where: { key },
        create: { key, value: stored },
        update: { value: stored },
      });
    });
    return this.prisma.$transaction(ops);
  }

  async getApiSettings() {
    const keys = [
      "resend_api_key", "email_from", "email_from_name",
      "s3_endpoint", "s3_region", "s3_bucket_name", "s3_access_key_id", "s3_secret_access_key", "s3_public_url_base",
      "supabase_project_url", "supabase_anon_key",
      "google_analytics_id",
      "e2b_api_key", "e2b_template",
    ];
    const rows = await this.prisma.siteSetting.findMany({ where: { key: { in: keys } } });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      resend_key_set:           !!map.resend_api_key,
      email_from:               map.email_from               ?? "",
      email_from_name:          map.email_from_name          ?? "",
      s3_access_key_id_set:     !!map.s3_access_key_id,
      s3_secret_access_key_set: !!map.s3_secret_access_key,
      s3_endpoint:              map.s3_endpoint              ?? "",
      s3_region:                map.s3_region                ?? "us-east-1",
      s3_bucket_name:           map.s3_bucket_name           ?? "",
      s3_public_url_base:       map.s3_public_url_base       ?? "",
      supabase_project_url:     map.supabase_project_url     ?? "",
      supabase_anon_key:        map.supabase_anon_key        ?? "",
      google_analytics_id:      map.google_analytics_id      ?? "",
      e2b_key_set:              !!map.e2b_api_key,
      e2b_template:             map.e2b_template             ?? "",
    };
  }

  // One-time migration for the SENSITIVE_SETTING_KEYS rows that predate
  // field-level encryption — re-saves each through upsert() so it picks up
  // encryption, without ever returning the real value to the caller.
  // Safe to call more than once: encryptSettingValue() on an already-"enc:v1:"
  // value just re-encrypts it under a fresh IV, which decrypts the same.
  async migrateSensitiveSettingsToEncrypted(): Promise<{ migrated: string[]; skipped: string[] }> {
    const all = await this.getAll();
    const migrated: string[] = [];
    const skipped: string[] = [];
    for (const key of SENSITIVE_SETTING_KEYS) {
      const value = all[key];
      if (!value) { skipped.push(key); continue; }
      await this.upsert(key, value);
      migrated.push(key);
    }
    return { migrated, skipped };
  }

  async getPaymentSettings() {
    const keys = ["stripe_publishable_key", "stripe_secret_key", "stripe_webhook_secret", "stripe_mode"];
    const rows = await this.prisma.siteSetting.findMany({ where: { key: { in: keys } } });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      stripe_publishable_key:    map.stripe_publishable_key   ?? "",
      stripe_secret_key_set:     !!map.stripe_secret_key,
      stripe_webhook_secret_set: !!map.stripe_webhook_secret,
      stripe_mode:               map.stripe_mode              ?? "test",
    };
  }
}
