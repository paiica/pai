import { Controller, Get, Post, Patch, Put, Delete, Body, Param, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { MembershipBenefitsService } from "./membership-benefits.service";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AdminPermissionGuard } from "../../common/guards/admin-permission.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { RequireAdminPermission } from "../../common/decorators/admin-permission.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";

@ApiTags("Membership Benefits")
@ApiBearerAuth()
@UseGuards(RolesGuard, AdminPermissionGuard)
@Roles(Role.admin, Role.super_admin)
@RequireAdminPermission("membership_management")
@Controller("admin/membership-benefits")
export class MembershipBenefitsController {
  constructor(private service: MembershipBenefitsService) {}

  @Get()
  @ApiOperation({ summary: "Admin: list the membership benefit catalog" })
  list() {
    return this.service.list();
  }

  @Post()
  @ApiOperation({ summary: "Admin: add a benefit to the catalog" })
  create(@CurrentUser("id") actorId: string, @Body() dto: any) {
    return this.service.create(dto, actorId);
  }

  @Patch(":id")
  @ApiOperation({ summary: "Admin: update a benefit" })
  update(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body() dto: any) {
    return this.service.update(id, dto, actorId);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Admin: delete a benefit" })
  delete(@CurrentUser("id") actorId: string, @Param("id") id: string) {
    return this.service.delete(id, actorId);
  }

  @Put("reorder")
  @ApiOperation({ summary: "Admin: reorder the full benefit catalog" })
  reorder(@CurrentUser("id") actorId: string, @Body("ordered_ids") orderedIds: string[]) {
    return this.service.reorder(orderedIds ?? [], actorId);
  }

  @Put(":planId/assign")
  @ApiOperation({ summary: "Admin: set which benefits a plan has" })
  assignToPlan(@CurrentUser("id") actorId: string, @Param("planId") planId: string, @Body("benefit_ids") benefitIds: string[]) {
    return this.service.assignToPlan(planId, benefitIds ?? [], actorId);
  }
}
