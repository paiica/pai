import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, ForbiddenException } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { MemberOffersService } from "./member-offers.service";
import { MembershipsService } from "./memberships.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AdminPermissionGuard } from "../../common/guards/admin-permission.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { RequireAdminPermission } from "../../common/decorators/admin-permission.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";

@ApiTags("Member Offers")
@Controller()
export class MemberOffersController {
  constructor(private service: MemberOffersService, private memberships: MembershipsService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("member-offers")
  @ApiOperation({ summary: "Member: list exclusive partner offers I'm entitled to see" })
  async listForMember(@CurrentUser("id") userId: string) {
    const membership = await this.memberships.getActiveMembershipForUser(userId);
    if (!membership) throw new ForbiddenException("An active membership is required");
    return this.service.listForMember(membership.plan_id);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Get("admin/member-offers")
  @ApiOperation({ summary: "Admin: list all partner offers" })
  adminList() {
    return this.service.adminList();
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Post("admin/member-offers")
  @ApiOperation({ summary: "Admin: create a partner offer" })
  create(@CurrentUser("id") actorId: string, @Body() dto: any) {
    return this.service.create(dto, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Patch("admin/member-offers/:id")
  @ApiOperation({ summary: "Admin: update an offer" })
  update(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body() dto: any) {
    return this.service.update(id, dto, actorId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard, AdminPermissionGuard)
  @Roles(Role.admin, Role.super_admin)
  @RequireAdminPermission("membership_management")
  @Delete("admin/member-offers/:id")
  @ApiOperation({ summary: "Admin: delete an offer" })
  delete(@CurrentUser("id") actorId: string, @Param("id") id: string) {
    return this.service.delete(id, actorId);
  }
}
