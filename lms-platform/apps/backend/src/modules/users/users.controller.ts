import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Res,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { Response } from "express";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { UsersService } from "./users.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { UpdateProfileDto } from "./dto/update-profile.dto";

@ApiTags("Users")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller("users")
export class UsersController {
  constructor(private usersService: UsersService) {}

  @Get("me/profile")
  @ApiOperation({ summary: "Get own profile" })
  getMyProfile(@CurrentUser("id") userId: string) {
    return this.usersService.findById(userId);
  }

  @Patch("me/profile")
  @ApiOperation({ summary: "Update own profile" })
  updateMyProfile(@CurrentUser("id") userId: string, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(userId, dto);
  }

  @Post("me/email-change")
  @ApiOperation({ summary: "Request email address change (sends verification email)" })
  requestEmailChange(
    @CurrentUser("id") userId: string,
    @Body("new_email") newEmail: string,
    @Body("current_password") currentPassword: string,
    @Body("app") app?: string,
  ) {
    return this.usersService.requestEmailChange(userId, newEmail, currentPassword, app);
  }

  @Get("email-change/verify")
  @Public()
  @ApiOperation({ summary: "Verify email change token (public)" })
  async verifyEmailChange(@Query("token") token: string, @Res() res: Response) {
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3001";
    try {
      const result = await this.usersService.verifyEmailChange(token);
      return res.redirect(result.redirect_url);
    } catch (err: any) {
      return res.redirect(`${frontendUrl}/profile?emailError=${encodeURIComponent(err.message)}`);
    }
  }

  @Patch("me/password")
  @ApiOperation({ summary: "Change own password" })
  changePassword(
    @CurrentUser("id") userId: string,
    @Body("current_password") currentPassword: string,
    @Body("new_password") newPassword: string,
  ) {
    return this.usersService.changePassword(userId, currentPassword, newPassword);
  }

  @Get()
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "List all users (admin)" })
  findAll(
    @Query("page") page = 1,
    @Query("limit") limit = 25,
    @Query("q") q?: string,
    @Query("role") role?: string,
    @Query("status") status?: string,
  ) {
    return this.usersService.findAll({ page: +page, limit: +limit, q, role, status });
  }

  @Get("export")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Export all users as CSV (admin)" })
  async exportCsv(
    @Query("q") q: string | undefined,
    @Query("role") role: string | undefined,
    @Query("status") status: string | undefined,
    @Res() res: Response,
  ) {
    const csv = await this.usersService.exportCsv({ q, role, status });
    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="users-${new Date().toISOString().split("T")[0]}.csv"`,
    );
    res.send(csv);
  }

  // ── Admin invitation (static route — must be before /:id) ────────────────────

  @Post("invite-admin")
  @Roles(Role.super_admin)
  @ApiOperation({ summary: "Invite a new admin user with tab permissions (super_admin)" })
  inviteAdmin(@Body() dto: { email: string; first_name: string; last_name: string; tabs: string[] }) {
    return this.usersService.inviteAdmin(dto);
  }

  // ── Bulk endpoints (must be before /:id to avoid NestJS route conflicts) ──────

  @Patch("bulk/activate")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Bulk activate users (admin)" })
  bulkActivate(@Body("ids") ids: string[]) {
    return this.usersService.bulkSetActive(ids, true);
  }

  @Patch("bulk/deactivate")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Bulk deactivate users (admin)" })
  bulkDeactivate(@Body("ids") ids: string[]) {
    return this.usersService.bulkSetActive(ids, false);
  }

  @Patch("bulk/role")
  @Roles(Role.super_admin)
  @ApiOperation({ summary: "Bulk change role (super_admin)" })
  bulkRole(@Body() body: { ids: string[]; role: Role; affiliate_access?: boolean }) {
    return this.usersService.bulkChangeRole(body.ids, body.role, body.affiliate_access);
  }

  @Post("bulk/require-password-reset")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Bulk send password reset emails (admin)" })
  bulkRequirePasswordReset(@Body("ids") ids: string[]) {
    return this.usersService.bulkRequirePasswordReset(ids);
  }

  @Delete("bulk")
  @Roles(Role.super_admin)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Bulk delete users (super_admin)" })
  bulkDelete(@Body("ids") ids: string[]) {
    return this.usersService.bulkDelete(ids);
  }

  // ── Single-user endpoints ────────────────────────────────────────────────────

  @Get(":id")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Get user by ID (admin)" })
  findOne(@Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.findById(id);
  }

  @Get(":id/full")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Get full cross-domain student detail — enrollments, certificates, courses, payments (admin)" })
  findOneFull(@Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.adminGetStudentDetail(id);
  }

  @Get(":id/learning-progress")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Module-by-module learning progress for each certification and course of a student (admin)" })
  findLearningProgress(@Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.adminGetStudentLearningProgress(id);
  }

  @Patch(":id/profile")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Update a user's profile fields (admin)" })
  adminUpdateProfile(@Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(id, dto);
  }

  @Get(":id/notes")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "List admin notes left on a user's profile (admin)" })
  listAdminNotes(@Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.listAdminNotes(id);
  }

  @Post(":id/notes")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Add an admin note to a user's profile (admin)" })
  addAdminNote(@CurrentUser("id") authorId: string, @Param("id", ParseUUIDPipe) id: string, @Body("body") body: string) {
    return this.usersService.addAdminNote(id, authorId, body);
  }

  @Patch(":id/role")
  @Roles(Role.super_admin)
  @ApiOperation({ summary: "Change user role (super_admin)" })
  changeRole(@CurrentUser("id") actorUserId: string, @Param("id", ParseUUIDPipe) id: string, @Body() body: { role: Role; affiliate_access?: boolean; can_view_exam_answers?: boolean; organization_id?: string }) {
    return this.usersService.changeRole(id, body.role, body.affiliate_access, body.can_view_exam_answers, body.organization_id, actorUserId);
  }

  @Patch(":id/deactivate")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Deactivate a user account (admin)" })
  deactivate(@CurrentUser("id") actorUserId: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.setActive(id, false, actorUserId);
  }

  @Patch(":id/activate")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Activate a user account (admin)" })
  activate(@CurrentUser("id") actorUserId: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.setActive(id, true, actorUserId);
  }

  @Post(":id/require-password-reset")
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Send password reset email to user (admin)" })
  requirePasswordReset(@CurrentUser("id") actorUserId: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.requirePasswordReset(id, undefined, actorUserId);
  }

  @Delete(":id")
  @Roles(Role.super_admin)
  @ApiOperation({ summary: "Hard delete a user (super_admin only)" })
  deleteUser(@CurrentUser("id") actorUserId: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.deleteUser(id, actorUserId);
  }

  // ── Admin Permissions ────────────────────────────────────────────────────────

  @Get(":id/admin-permissions")
  @Roles(Role.super_admin)
  @ApiOperation({ summary: "Get admin tab permissions for a user (super_admin)" })
  getAdminPermissions(@Param("id", ParseUUIDPipe) id: string) {
    return this.usersService.getAdminPermissions(id);
  }

  @Put(":id/admin-permissions")
  @Roles(Role.super_admin)
  @ApiOperation({ summary: "Set admin tab permissions for a user (super_admin)" })
  setAdminPermissions(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("tabs") tabs: string[],
  ) {
    return this.usersService.setAdminPermissions(id, tabs);
  }
}
