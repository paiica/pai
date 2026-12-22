import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Res, UseGuards, UseInterceptors, UploadedFile, BadRequestException } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { FileInterceptor } from "@nestjs/platform-express";
import { Response } from "express";
import { Role, InstitutionRole } from "@prisma/client";
import { InstitutionsService } from "./institutions.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { InstitutionRoleGuard } from "../../common/guards/institution-role.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { InstitutionRoles } from "../../common/decorators/institution-roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Throttle } from "@nestjs/throttler";
import { JoinViaSeatLinkDto } from "./dto/join-via-seat-link.dto";
import { UpdateInstitutionSettingsDto } from "./dto/update-institution-settings.dto";
import { allowMimeTypes, IMAGE_MIME_TYPES, DOCUMENT_MIME_TYPES } from "../uploads/uploads.controller";

@ApiTags("Institutions")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class InstitutionsController {
  constructor(private service: InstitutionsService) {}

  // ── PAII staff (admin app) — Access Pass seat pricing ───────────────────────

  @Get("admin/seat-price-tiers")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: list Access Pass volume-discount price tiers" })
  adminListSeatPriceTiers() {
    return this.service.adminListSeatPriceTiers();
  }

  @Patch("admin/seat-price-tiers/:id")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: update an Access Pass price tier's range/price" })
  adminUpdateSeatPriceTier(@Param("id") id: string, @Body() dto: Partial<{ min_seats: number; max_seats: number | null; price_per_seat: number }>) {
    return this.service.adminUpdateSeatPriceTier(id, dto);
  }

  @Patch("admin/institutions/:id/paths")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: enable/disable an institution's Access Pass" })
  adminSetInstitutionPaths(@Param("id") id: string, @Body() dto: Partial<{ has_access_pass: boolean }>) {
    return this.service.adminSetInstitutionPaths(id, dto);
  }

  @Get("admin/institutions/:id/access-pass")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: Access Pass seat pool for this institution — null if not enabled" })
  adminGetSeatLicense(@Param("id") id: string) {
    return this.service.getSeatLicense(id);
  }

  @Post("admin/institutions/:id/access-pass/grant")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: manually grant Access Pass seats without Stripe — for an invoiced/negotiated deal" })
  adminGrantSeats(@CurrentUser("id") userId: string, @Param("id") id: string, @Body() dto: { seat_count: number; expires_at?: string | null }) {
    return this.service.adminGrantSeats(id, dto, userId);
  }

  // ── PAII staff (admin app) ─────────────────────────────────────────────────

  @Get("admin/institutions")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: list all institutions" })
  adminList() {
    return this.service.adminList();
  }

  @Post("admin/institutions")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: create an institution" })
  adminCreate(@CurrentUser("id") userId: string, @Body() dto: { name: string; code: string; contact_email?: string; website?: string; description?: string; has_access_pass?: boolean }) {
    return this.service.adminCreate(dto, userId);
  }

  @Get("admin/institutions/:id")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: institution detail — domains, memberships" })
  adminGetDetail(@Param("id") id: string) {
    return this.service.adminGetDetail(id);
  }

  @Patch("admin/institutions/:id")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: update an institution's profile/status" })
  adminUpdate(@Param("id") id: string, @Body() dto: Partial<{ name: string; status: "active" | "suspended"; logo_url: string | null; description: string | null; website: string | null; contact_email: string | null }>) {
    return this.service.adminUpdate(id, dto);
  }

  @Get("admin/institutions/:id/members/export")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: export this institution's full member roster (all roles) as CSV" })
  async adminExportMembers(@Param("id") id: string, @Res() res: Response) {
    const csv = await this.service.adminExportMembersCsv(id);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="members-${new Date().toISOString().split("T")[0]}.csv"`);
    res.send(csv);
  }

  @Delete("admin/institutions/:id")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: delete an institution" })
  adminDeleteInstitution(@CurrentUser("id") userId: string, @Param("id") id: string) {
    return this.service.adminDeleteInstitution(id, userId);
  }

  @Post("admin/institutions/:id/domains")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: register + verify a domain for an institution" })
  adminAddDomain(@CurrentUser("id") userId: string, @Param("id") id: string, @Body() dto: { domain: string }) {
    return this.service.adminAddDomain(id, dto.domain, userId);
  }

  @Delete("admin/institutions/:id/domains/:domainId")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: remove a domain from an institution" })
  adminRemoveDomain(@CurrentUser("id") userId: string, @Param("id") id: string, @Param("domainId") domainId: string) {
    return this.service.adminRemoveDomain(id, domainId, userId);
  }

  @Post("admin/institutions/:id/owner")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: provision the first owner account for an institution" })
  adminProvisionOwner(@CurrentUser("id") userId: string, @Param("id") id: string, @Body() dto: { email: string; first_name: string; last_name: string }) {
    return this.service.adminProvisionOwner(id, dto, userId);
  }

  // The institution-side resend route (further down) requires someone to
  // already be logged in at that institution — no help if the very first
  // invite email (owner included) never arrived. This gives PAII staff a
  // way to retry without that chicken-and-egg problem.
  @Post("admin/institutions/:id/memberships/:membershipId/resend-invite")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: resend a still-pending invite's password-setup email" })
  adminResendInvite(@CurrentUser("id") userId: string, @Param("id") id: string, @Param("membershipId") membershipId: string) {
    return this.service.resendProfessorInvite(id, membershipId, userId);
  }

  @Post("admin/institutions/:id/students")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: directly add a student (new or existing account) to an institution" })
  adminInviteStudent(@CurrentUser("id") userId: string, @Param("id") id: string, @Body() dto: { email: string; first_name?: string; last_name?: string }) {
    return this.service.inviteStudent(id, userId, dto);
  }

  @Get("admin/institutions/:id/certification-deals")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: list this institution's certification discount/exam-exemption deals" })
  adminListCertificationDeals(@Param("id") id: string) {
    return this.service.adminListCertificationDeals(id);
  }

  @Post("admin/institutions/:id/certification-deals")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: create a certification deal for this institution" })
  adminCreateCertificationDeal(
    @CurrentUser("id") userId: string,
    @Param("id") id: string,
    @Body() dto: { certification_id: string; discount_type: "percentage" | "fixed"; discount_value: number; exam_exempt?: boolean },
  ) {
    return this.service.adminCreateCertificationDeal(id, dto, userId);
  }

  @Patch("admin/institutions/:id/certification-deals/:dealId")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: update a certification deal's terms" })
  adminUpdateCertificationDeal(
    @CurrentUser("id") userId: string,
    @Param("id") id: string,
    @Param("dealId") dealId: string,
    @Body() dto: Partial<{ discount_type: "percentage" | "fixed"; discount_value: number; exam_exempt: boolean; is_active: boolean }>,
  ) {
    return this.service.adminUpdateCertificationDeal(id, dealId, dto, userId);
  }

  @Delete("admin/institutions/:id/certification-deals/:dealId")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: delete a certification deal" })
  adminDeleteCertificationDeal(@CurrentUser("id") userId: string, @Param("id") id: string, @Param("dealId") dealId: string) {
    return this.service.adminDeleteCertificationDeal(id, dealId, userId);
  }

  // ── PAII staff (admin app) — institution applications ───────────────────────

  @Get("admin/institution-applications")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: review queue of public institution applications" })
  adminListApplications(@Query("status") status?: "pending" | "info_requested" | "approved" | "rejected") {
    return this.service.adminListApplications(status);
  }

  @Post("admin/institution-applications/:id/approve")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: approve an application — creates the institution and invites the owner" })
  adminApproveApplication(@CurrentUser("id") userId: string, @Param("id") id: string, @Body() dto: { code: string }) {
    return this.service.adminApproveApplication(id, dto, userId);
  }

  @Post("admin/institution-applications/:id/reject")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: reject an application" })
  adminRejectApplication(@CurrentUser("id") userId: string, @Param("id") id: string, @Body() dto: { reason?: string }) {
    return this.service.adminRejectApplication(id, dto, userId);
  }

  @Post("admin/institution-applications/:id/request-info")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: ask the applicant for more information before deciding" })
  adminRequestMoreInfo(@CurrentUser("id") userId: string, @Param("id") id: string, @Body() dto: { message: string }) {
    return this.service.adminRequestMoreInfo(id, dto, userId);
  }

  // ── Institution admin (academia app) ───────────────────────────────────────

  @Get("institutions/:institutionId/dashboard")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: dashboard counts" })
  getDashboard(@Param("institutionId") institutionId: string) {
    return this.service.getDashboard(institutionId);
  }

  @Get("institutions/:institutionId/activity")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: activity/audit log for this institution" })
  getActivity(@Param("institutionId") institutionId: string, @Query() query: { action?: string; page?: string; limit?: string }) {
    return this.service.getActivity(institutionId, query);
  }

  @Get("institutions/:institutionId/invoices")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: Access Pass seat purchase invoice/receipt history" })
  getInvoices(@Param("institutionId") institutionId: string) {
    return this.service.getInvoices(institutionId);
  }

  @Get("institutions/:institutionId/settings")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: profile + domains" })
  getSettings(@Param("institutionId") institutionId: string) {
    return this.service.getSettings(institutionId);
  }

  @Patch("institutions/:institutionId/settings")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: update branding/profile" })
  updateSettings(@Param("institutionId") institutionId: string, @Body() dto: UpdateInstitutionSettingsDto) {
    return this.service.updateSettings(institutionId, dto);
  }

  @Post("institutions/:institutionId/domains")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: add a domain for self-service DNS verification" })
  requestDomainVerification(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Body() dto: { domain: string }) {
    return this.service.requestDomainVerification(institutionId, dto.domain, userId);
  }

  @Post("institutions/:institutionId/domains/:domainId/verify")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: check the TXT record and mark the domain verified" })
  verifyDomainDns(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Param("domainId") domainId: string) {
    return this.service.verifyDomainDns(institutionId, domainId, userId);
  }

  @Delete("institutions/:institutionId/domains/:domainId")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: remove a domain" })
  removeDomainSelfService(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Param("domainId") domainId: string) {
    return this.service.removeDomainSelfService(institutionId, domainId, userId);
  }

  @Get("institutions/:institutionId/professors")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: list professors/admins (paginated, searchable)" })
  getProfessors(@Param("institutionId") institutionId: string, @Query() query: { page?: string; limit?: string; search?: string }) {
    return this.service.getProfessors(institutionId, query);
  }

  @Get("institutions/:institutionId/professors/export")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: export professors/admins as CSV" })
  async exportProfessors(@Param("institutionId") institutionId: string, @Query("search") search: string | undefined, @Res() res: Response) {
    const csv = await this.service.exportProfessorsCsv(institutionId, search);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="professors-${new Date().toISOString().split("T")[0]}.csv"`);
    res.send(csv);
  }

  @Post("institutions/:institutionId/professors/invite")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: invite a professor or co-admin" })
  inviteProfessor(
    @Param("institutionId") institutionId: string,
    @CurrentUser("id") userId: string,
    @Body() dto: { email: string; first_name?: string; last_name?: string; role?: "admin" | "professor" },
  ) {
    return this.service.inviteProfessor(institutionId, userId, dto);
  }

  @Post("institutions/:institutionId/professors/:membershipId/resend-invite")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: resend the password-setup email for a still-pending invite" })
  resendInvite(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Param("membershipId") membershipId: string) {
    return this.service.resendProfessorInvite(institutionId, membershipId, userId);
  }

  @Patch("institutions/:institutionId/memberships/:membershipId")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: change a member's role between admin and professor" })
  updateMembershipRole(
    @CurrentUser("id") userId: string,
    @Param("institutionId") institutionId: string,
    @Param("membershipId") membershipId: string,
    @Body() dto: { role: "admin" | "professor" },
  ) {
    return this.service.updateMembershipRole(institutionId, membershipId, dto.role, userId);
  }

  @Delete("institutions/:institutionId/professors/:membershipId")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: suspend a professor's membership" })
  removeProfessor(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Param("membershipId") membershipId: string) {
    return this.service.removeProfessor(institutionId, membershipId, userId);
  }

  @Delete("institutions/:institutionId/professors/:membershipId/permanent")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: permanently delete a professor's membership — blocked if they've authored any courses here" })
  deleteProfessor(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Param("membershipId") membershipId: string) {
    return this.service.deleteProfessor(institutionId, membershipId, userId);
  }

  @Get("institutions/:institutionId/students")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: student roster (paginated, searchable)" })
  getStudents(@Param("institutionId") institutionId: string, @Query() query: { page?: string; limit?: string; search?: string }) {
    return this.service.getStudents(institutionId, query);
  }

  @Get("institutions/:institutionId/students/export")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: export the student roster as CSV" })
  async exportStudents(@Param("institutionId") institutionId: string, @Query("search") search: string | undefined, @Res() res: Response) {
    const csv = await this.service.exportStudentsCsv(institutionId, search);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="students-${new Date().toISOString().split("T")[0]}.csv"`);
    res.send(csv);
  }

  @Post("institutions/:institutionId/students/invite")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: directly add a student by email (not domain-auto-join)" })
  inviteStudent(
    @Param("institutionId") institutionId: string,
    @CurrentUser("id") userId: string,
    @Body() dto: { email: string; first_name?: string; last_name?: string },
  ) {
    return this.service.inviteStudent(institutionId, userId, dto);
  }

  @Post("institutions/:institutionId/students/:membershipId/resend-invite")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: resend the password-setup email for a still-pending student invite" })
  resendStudentInvite(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Param("membershipId") membershipId: string) {
    return this.service.resendProfessorInvite(institutionId, membershipId, userId);
  }

  @Delete("institutions/:institutionId/students/:membershipId")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: suspend a directly-added student's membership" })
  removeStudent(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Param("membershipId") membershipId: string) {
    return this.service.removeProfessor(institutionId, membershipId, userId);
  }

  @Delete("institutions/:institutionId/students/:membershipId/permanent")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: permanently delete a student's membership (their account/enrollments/certificates elsewhere are untouched)" })
  deleteStudent(@CurrentUser("id") userId: string, @Param("institutionId") institutionId: string, @Param("membershipId") membershipId: string) {
    return this.service.deleteStudent(institutionId, membershipId, userId);
  }

  @Get("institutions/:institutionId/pending-exemptions")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: students awaiting confirmation that they finished the university's program, under an exam-exempt deal" })
  getPendingExemptions(@Param("institutionId") institutionId: string) {
    return this.service.getPendingExemptions(institutionId);
  }

  @Post("institutions/:institutionId/pending-exemptions/:enrollmentId/confirm")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: confirm a student finished the program — queues their PAII certificate for PAII staff review, no exam needed" })
  confirmCompletion(
    @CurrentUser("id") userId: string,
    @Param("institutionId") institutionId: string,
    @Param("enrollmentId") enrollmentId: string,
    @Body() dto: { reason?: string },
  ) {
    return this.service.confirmCompletion(institutionId, enrollmentId, userId, dto?.reason);
  }

  // ── PAII staff (admin app) — exam-exemption review queue ───────────────────

  @Get("admin/institutions/:id/pending-completions")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: this institution's exam-exempt completions awaiting PAII review" })
  adminListPendingCompletions(@Param("id") id: string) {
    return this.service.adminListPendingCompletions(id);
  }

  @Get("admin/pending-completions")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: exam-exempt completions awaiting PAII review, across every institution" })
  adminListAllPendingCompletions() {
    return this.service.adminListPendingCompletions();
  }

  @Get("admin/students/:userId/course-history")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: a student's own PAII course enrollment/completion history" })
  adminGetStudentCourseHistory(@Param("userId") userId: string) {
    return this.service.adminGetStudentCourseHistory(userId);
  }

  @Post("admin/pending-completions/:completionId/approve")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: approve an institution's completion confirmation — issues the certificate" })
  adminApproveCompletion(@CurrentUser("id") userId: string, @Param("completionId") completionId: string) {
    return this.service.adminApproveCompletion(completionId, userId);
  }

  @Post("admin/pending-completions/:completionId/reject")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: reject an institution's completion confirmation — the institution can revise and resubmit" })
  adminRejectCompletion(
    @CurrentUser("id") userId: string,
    @Param("completionId") completionId: string,
    @Body() dto: { reason: string },
  ) {
    return this.service.adminRejectCompletion(completionId, userId, dto.reason);
  }

  // ── Access Pass (academia app, institution self-service) ───────────────────

  @Get("institutions/:institutionId/access-pass")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: Access Pass seat pool (purchased/used/available), expiry, and current price tiers — null if Access Pass isn't enabled" })
  getSeatLicense(@Param("institutionId") institutionId: string) {
    return this.service.getSeatLicense(institutionId);
  }

  @Get("institutions/:institutionId/access-pass/redemptions")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: roster of students who've redeemed an Access Pass seat, plus a breakdown by how they were added" })
  getSeatRedemptions(@Param("institutionId") institutionId: string) {
    return this.service.getSeatRedemptions(institutionId);
  }

  @Get("institutions/:institutionId/access-pass/invite-link")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: get (or lazily create) the self-service student redemption link" })
  getSeatInviteLink(@Param("institutionId") institutionId: string) {
    return this.service.getSeatInviteLink(institutionId);
  }

  @Post("institutions/:institutionId/access-pass/invite-link/regenerate")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: regenerate the student redemption link (invalidates the old one)" })
  regenerateSeatInviteLink(@Param("institutionId") institutionId: string) {
    return this.service.regenerateSeatInviteLink(institutionId);
  }

  @Post("institutions/:institutionId/access-pass/students")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: add one student by email, consuming an Access Pass seat" })
  addAccessPassStudentManual(
    @CurrentUser("id") userId: string,
    @Param("institutionId") institutionId: string,
    @Body() dto: { email: string; first_name?: string; last_name?: string },
  ) {
    return this.service.addAccessPassStudentManual(institutionId, dto, userId);
  }

  @Post("institutions/:institutionId/access-pass/students/bulk")
  @UseGuards(InstitutionRoleGuard)
  @InstitutionRoles(InstitutionRole.owner, InstitutionRole.admin)
  @ApiOperation({ summary: "Institution admin: bulk-add students (e.g. from a CSV), consuming an Access Pass seat per row — best-effort, reports per-row success/failure" })
  addAccessPassStudentsBulk(
    @CurrentUser("id") userId: string,
    @Param("institutionId") institutionId: string,
    @Body() dto: { rows: { email: string; first_name?: string; last_name?: string }[] },
  ) {
    return this.service.addAccessPassStudentsBulk(institutionId, dto.rows, userId);
  }

  // ── Public storefront (marketing-site) ──────────────────────────────────────

  @Public()
  // Anonymous form: a few submissions a minute per visitor is plenty.
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post("institutions/apply")
  @ApiOperation({ summary: "Public: submit an Academic Partnerships application — reviewed by PAII staff before anything goes live" })
  submitApplication(@Body() dto: {
    institution_name: string; institution_type?: string;
    contact_name: string; contact_title?: string; contact_email: string; contact_phone?: string;
    website?: string; domain?: string;
    address_line1?: string; city?: string; state_province?: string; postal_code?: string; country?: string;
    student_count?: number; programs_offered?: string;
    message?: string;
    partnership_category?: string; existing_ai_programs?: string; areas_of_interest?: string[];
    collaboration_description?: string; expected_timeline?: string; document_url?: string;
  }) {
    return this.service.submitApplication(dto);
  }

  @Public()
  // Anonymous upload into the storage bucket: limit it per visitor.
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post("institutions/apply/upload-document")
  @ApiOperation({ summary: "Public: upload a supporting document for an Academic Partnerships application, ahead of submitting it" })
  @UseInterceptors(FileInterceptor("file", {
    storage: {
      _handleFile(_req: any, file: any, cb: any) {
        const chunks: Buffer[] = [];
        file.stream.on("data", (chunk: Buffer) => chunks.push(chunk));
        file.stream.on("end", () => cb(null, { buffer: Buffer.concat(chunks) }));
        file.stream.on("error", (err: Error) => cb(err));
      },
      _removeFile(_req: any, _file: any, cb: any) { cb(null); },
    } as any,
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: allowMimeTypes([...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES]),
  }))
  async uploadApplicationDocument(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException("No file received");
    const url = await this.service.uploadApplicationDocument(file.buffer, file.originalname, file.mimetype);
    return { url };
  }

  @Public()
  @Get("institutions/apply/seat-price-tiers")
  @ApiOperation({ summary: "Public: list Access Pass volume-discount price tiers, for the apply form's pricing preview" })
  getApplySeatPriceTiers() {
    return this.service.adminListSeatPriceTiers();
  }

  @Public()
  @Get("access-pass/join/:token")
  @ApiOperation({ summary: "Public: look up an Access Pass redemption link (institution name, seats available, expired?)" })
  getSeatJoinInfo(@Param("token") token: string) {
    return this.service.getSeatJoinInfo(token);
  }

  @Public()
  @Post("access-pass/join/:token")
  @ApiOperation({ summary: "Public: redeem an Access Pass seat — creates the student's account directly" })
  joinViaSeatLink(@Param("token") token: string, @Body() dto: JoinViaSeatLinkDto) {
    return this.service.joinViaSeatLink(token, dto);
  }

  @Public()
  @Get("institutions/public")
  @ApiOperation({ summary: "Public: list active institutions with a public storefront" })
  getPublicList() {
    return this.service.getPublicList();
  }

  @Public()
  @Get("institutions/public/:slug")
  @ApiOperation({ summary: "Public: institution storefront profile by slug" })
  getPublicBySlug(@Param("slug") slug: string) {
    return this.service.getPublicBySlug(slug);
  }

  // ── Professor's own view (professors app) ──────────────────────────────────

  @Get("me/institution-memberships")
  @ApiOperation({ summary: "All of my active institution memberships, any role (for the student portal's My University link)" })
  getMyMemberships(@CurrentUser("id") userId: string) {
    return this.service.getMyMemberships(userId);
  }
}
