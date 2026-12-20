import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards, Res } from "@nestjs/common";
import { Response } from "express";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { MembershipsService } from "./memberships.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AdminPermissionGuard } from "../../common/guards/admin-permission.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { RequireAdminPermission } from "../../common/decorators/admin-permission.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";

@ApiTags("Memberships")
@Controller()
export class MembershipsController {
  constructor(private service: MembershipsService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("memberships/me")
  @ApiOperation({ summary: "My current membership, if any" })
  getMyMembership(@CurrentUser("id") userId: string) {
    return this.service.getMyMembership(userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("memberships/me/credential")
  @ApiOperation({ summary: "Download my membership credential as a PDF" })
  async downloadCredential(@CurrentUser("id") userId: string, @Res() res: Response) {
    const { buffer, filename } = await this.service.generateCredentialPdf(userId);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Public()
  @Get("memberships/verify/:membershipNumber")
  @ApiOperation({ summary: "Public: verify a membership credential — no PII beyond name/tier/dates" })
  verify(@Param("membershipNumber") membershipNumber: string) {
    return this.service.verify(membershipNumber);
  }

  // ── Admin ────────────────────────────────────────────────────────────────

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Get("admin/memberships/overview")
  @ApiOperation({ summary: "Admin: membership dashboard stats" })
  adminOverview() {
    return this.service.adminOverview();
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Get("admin/memberships")
  @ApiOperation({ summary: "Admin: list/search/filter members" })
  adminList(@Query() query: any) {
    return this.service.adminListMembers(query);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Get("admin/memberships/export")
  @ApiOperation({ summary: "Admin: export members as CSV" })
  async adminExport(@Query() query: any, @Res() res: Response) {
    const csv = await this.service.adminExportMembersCsv(query);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="members-${new Date().toISOString().split("T")[0]}.csv"`);
    res.send(csv);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Get("admin/users/:userId/membership")
  @ApiOperation({ summary: "Admin: this student's current membership, if any" })
  adminGetForUser(@Param("userId") userId: string) {
    return this.service.getMyMembership(userId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/users/:userId/membership")
  @ApiOperation({ summary: "Admin: grant this student a membership (paid-on-record or complimentary)" })
  adminGrant(@CurrentUser("id") actorId: string, @Param("userId") userId: string, @Body() dto: any) {
    return this.service.adminGrantIndividual(userId, dto, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/memberships/:id/extend")
  @ApiOperation({ summary: "Admin: extend a membership's expiry date" })
  adminExtend(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body("expires_at") expiresAt: string) {
    return this.service.adminExtend(id, expiresAt, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/memberships/:id/suspend")
  @ApiOperation({ summary: "Admin: suspend a membership" })
  adminSuspend(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body("reason") reason: string) {
    return this.service.adminSuspend(id, reason, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/memberships/:id/reactivate")
  @ApiOperation({ summary: "Admin: reactivate a suspended membership" })
  adminReactivate(@CurrentUser("id") actorId: string, @Param("id") id: string) {
    return this.service.adminReactivate(id, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/memberships/:id/revoke")
  @ApiOperation({ summary: "Admin: revoke a membership" })
  adminRevoke(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body("reason") reason: string) {
    return this.service.adminRevoke(id, reason, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/memberships/:id/upgrade")
  @ApiOperation({ summary: "Admin: move a membership to a different plan" })
  adminUpgrade(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body("plan_id") planId: string) {
    return this.service.adminUpgrade(id, planId, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/memberships/bulk-assign/preview")
  @ApiOperation({ summary: "Admin: preview a bulk membership assignment before confirming" })
  adminBulkPreview(@Body() dto: { emails: string[]; plan_id: string }) {
    return this.service.adminBulkPreview(dto.emails ?? [], dto.plan_id);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/memberships/bulk-assign")
  @ApiOperation({ summary: "Admin: execute a bulk membership assignment" })
  adminBulkAssign(@CurrentUser("id") actorId: string, @Body() dto: { emails: string[]; plan_id: string; complimentary?: boolean; reason?: string; started_at?: string; expires_at?: string; send_emails?: boolean }) {
    return this.service.adminBulkAssign(dto.emails ?? [], dto.plan_id, dto, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/memberships/bulk-assign-by-domain/preview")
  @ApiOperation({ summary: "Admin: preview a domain-based bulk membership assignment before confirming" })
  adminBulkPreviewByDomain(@Body() dto: { domain: string; plan_id: string }) {
    return this.service.adminBulkPreviewByDomain(dto.domain ?? "", dto.plan_id);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/memberships/bulk-assign-by-domain")
  @ApiOperation({ summary: "Admin: execute a domain-based bulk membership assignment, optionally affiliating matched students with an institution or organization" })
  adminBulkAssignByDomain(@CurrentUser("id") actorId: string, @Body() dto: {
    domain: string; plan_id: string; complimentary?: boolean; reason?: string; started_at?: string; expires_at?: string;
    send_emails?: boolean; institution_id?: string; organization_id?: string;
  }) {
    return this.service.adminBulkAssignByDomain(dto.domain ?? "", dto.plan_id, dto, actorId);
  }
}
