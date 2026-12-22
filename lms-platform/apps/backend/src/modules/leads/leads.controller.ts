import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Res, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import type { Response } from "express";
import { LeadsService } from "./leads.service";
import { Public } from "../../common/decorators/public.decorator";
import { Throttle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CaptureLeadDto } from "./dto/capture-lead.dto";

@ApiTags("Leads")
@Controller("leads")
export class LeadsController {
  constructor(private service: LeadsService) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post()
  @ApiOperation({ summary: "Capture a lead (public — blog subscribe popup)" })
  capture(@Body() dto: CaptureLeadDto) {
    return this.service.capture(dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @Get()
  @ApiOperation({ summary: "List captured leads (admin)" })
  adminList(
    @Query("page") page = "1",
    @Query("limit") limit = "25",
    @Query("q") q?: string,
    @Query("source") source?: string,
    @Query("unread") unread?: string,
  ) {
    return this.service.adminList(parseInt(page), parseInt(limit), { q, source, unreadOnly: unread === "true" });
  }

  // Static route — must come before any future `:id` GET route.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @Get("export")
  @ApiOperation({ summary: "Export leads as CSV (admin)" })
  async exportCsv(
    @Query("q") q: string | undefined,
    @Query("source") source: string | undefined,
    @Query("unread") unread: string | undefined,
    @Res() res: Response,
  ) {
    const csv = await this.service.exportCsv({ q, source, unreadOnly: unread === "true" });
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="leads-${new Date().toISOString().split("T")[0]}.csv"`);
    res.send(csv);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @Patch("read-all")
  @ApiOperation({ summary: "Mark all (filtered) leads as read (admin)" })
  markAllRead(@Query("q") q?: string, @Query("source") source?: string) {
    return this.service.markAllRead({ q, source });
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @Patch(":id/read")
  @ApiOperation({ summary: "Mark a lead read/unread (admin)" })
  markRead(@Param("id") id: string, @Body("is_read") isRead: boolean) {
    return this.service.markRead(id, isRead);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @Delete(":id")
  @ApiOperation({ summary: "Delete a lead (admin)" })
  adminDelete(@Param("id") id: string) {
    return this.service.adminDelete(id);
  }
}
