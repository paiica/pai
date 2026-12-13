import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { StatusService } from "./status.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";

@ApiTags("Status")
@Controller()
export class StatusController {
  constructor(private service: StatusService) {}

  @Public()
  @Get("status/public")
  @ApiOperation({ summary: "Public system status + recent public incidents" })
  getPublic() {
    return this.service.getPublic();
  }

  @Get("status/components")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "List system components (admin)" })
  getAllComponents() {
    return this.service.getAllComponents();
  }

  @Post("status/components")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Create a system component (admin)" })
  createComponent(@Body() dto: { name: string; status?: string; sort_order?: number }) {
    return this.service.createComponent(dto);
  }

  @Patch("status/components/:id")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Update a system component (admin)" })
  updateComponent(@Param("id") id: string, @Body() dto: { name?: string; status?: string; sort_order?: number }) {
    return this.service.updateComponent(id, dto);
  }

  @Delete("status/components/:id")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Remove a system component (admin)" })
  removeComponent(@Param("id") id: string) {
    return this.service.removeComponent(id);
  }

  @Get("incidents")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "List all incident log entries, incl. internal (admin)" })
  getAllIncidents() {
    return this.service.getAllIncidents();
  }

  @Post("incidents")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Log an incident or tabletop exercise (admin)" })
  createIncident(@CurrentUser("id") userId: string, @Body() dto: any) {
    return this.service.createIncident(userId, dto);
  }

  @Patch("incidents/:id")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Update an incident log entry (admin)" })
  updateIncident(@Param("id") id: string, @Body() dto: any) {
    return this.service.updateIncident(id, dto);
  }

  @Delete("incidents/:id")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Remove an incident log entry (admin)" })
  removeIncident(@Param("id") id: string) {
    return this.service.removeIncident(id);
  }
}
