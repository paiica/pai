import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { MembershipPlansService } from "./membership-plans.service";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AdminPermissionGuard } from "../../common/guards/admin-permission.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { RequireAdminPermission } from "../../common/decorators/admin-permission.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";

@ApiTags("Membership Plans")
@Controller()
export class MembershipPlansController {
  constructor(private service: MembershipPlansService) {}

  @Public()
  @Get("membership-plans")
  @ApiOperation({ summary: "Public: list active, publicly-visible membership plans (marketing site + student purchase page)" })
  publicList() {
    return this.service.publicList();
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Get("admin/membership-plans")
  @ApiOperation({ summary: "Admin: list all membership plans" })
  adminList() {
    return this.service.adminList();
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Get("admin/membership-plans/:id")
  @ApiOperation({ summary: "Admin: get a single membership plan" })
  adminGetOne(@Param("id") id: string) {
    return this.service.adminGetOne(id);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/membership-plans")
  @ApiOperation({ summary: "Admin: create a membership plan" })
  adminCreate(@CurrentUser("id") actorId: string, @Body() dto: any) {
    return this.service.adminCreate(dto, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/membership-plans/:id")
  @ApiOperation({ summary: "Admin: update a membership plan" })
  adminUpdate(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body() dto: any) {
    return this.service.adminUpdate(id, dto, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/membership-plans/:id/duplicate")
  @ApiOperation({ summary: "Admin: duplicate a membership plan" })
  adminDuplicate(@CurrentUser("id") actorId: string, @Param("id") id: string) {
    return this.service.adminDuplicate(id, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Delete("admin/membership-plans/:id")
  @ApiOperation({ summary: "Admin: delete a membership plan" })
  adminDelete(@CurrentUser("id") actorId: string, @Param("id") id: string) {
    return this.service.adminDelete(id, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/membership-plans/:id/free-courses")
  @ApiOperation({ summary: "Admin: set which courses are free for this plan" })
  setFreeCourses(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body("course_ids") courseIds: string[]) {
    return this.service.setFreeCourses(id, courseIds ?? [], actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/membership-plans/:id/free-certifications")
  @ApiOperation({ summary: "Admin: set which certifications are free for this plan" })
  setFreeCertifications(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body("certification_ids") certificationIds: string[]) {
    return this.service.setFreeCertifications(id, certificationIds ?? [], actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/membership-plans/:id/discount-rules")
  @ApiOperation({ summary: "Admin: set this plan's course/certification discount rules" })
  setDiscountRules(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body("rules") rules: any[]) {
    return this.service.setDiscountRules(id, rules ?? [], actorId);
  }
}
