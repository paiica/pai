import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { MemberResourcesService } from "./member-resources.service";
import { MembershipsService } from "./memberships.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AdminPermissionGuard } from "../../common/guards/admin-permission.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { RequireAdminPermission } from "../../common/decorators/admin-permission.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ForbiddenException } from "@nestjs/common";

@ApiTags("Member Resources")
@Controller()
export class MemberResourcesController {
  constructor(private service: MemberResourcesService, private memberships: MembershipsService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("member-resources")
  @ApiOperation({ summary: "Member: list published research/career resources I'm entitled to see" })
  async listForMember(@CurrentUser("id") userId: string, @Query("type") type: "research" | "career") {
    const membership = await this.memberships.getActiveMembershipForUser(userId);
    if (!membership) throw new ForbiddenException("An active membership is required");
    return this.service.listForMember(type, membership.plan_id);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Get("admin/member-resources")
  @ApiOperation({ summary: "Admin: list all research/career resources" })
  adminList(@Query("type") type?: "research" | "career") {
    return this.service.adminList(type);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/member-resources")
  @ApiOperation({ summary: "Admin: create a research/career resource" })
  create(@CurrentUser("id") actorId: string, @Body() dto: any) {
    return this.service.create(dto, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/member-resources/:id")
  @ApiOperation({ summary: "Admin: update a resource" })
  update(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body() dto: any) {
    return this.service.update(id, dto, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Delete("admin/member-resources/:id")
  @ApiOperation({ summary: "Admin: delete a resource" })
  delete(@CurrentUser("id") actorId: string, @Param("id") id: string) {
    return this.service.delete(id, actorId);
  }
}
