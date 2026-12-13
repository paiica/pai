import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards, HttpCode, HttpStatus } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Role } from "@prisma/client";
import { DataSubjectRequestsService } from "./data-subject-requests.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";

@ApiTags("Data Subject Requests")
@Controller("data-subject-requests")
export class DataSubjectRequestsController {
  constructor(private service: DataSubjectRequestsService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  @ApiOperation({ summary: "Submit a data subject rights request (public — no account needed)" })
  create(@Body() dto: { requester_email: string; requester_name?: string; request_type: string; details?: string }) {
    return this.service.create(dto);
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "List data subject requests (admin)" })
  getAll(@Query("status") status?: string) {
    return this.service.getAll(status);
  }

  @Patch(":id")
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Update a data subject request's status/notes (admin)" })
  update(@Param("id") id: string, @CurrentUser("id") userId: string, @Body() dto: { status?: string; internal_notes?: string }) {
    return this.service.update(id, userId, dto);
  }
}
