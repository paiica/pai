import { Controller, Post, Get, Param, Body, Query, Res, UseGuards, ParseUUIDPipe } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Response } from "express";
import { Role } from "@prisma/client";
import { UserReportsService } from "./user-reports.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";

@ApiTags("User Reports")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.admin, Role.super_admin)
@Controller("admin/users/:id/report")
export class UserReportsController {
  constructor(private service: UserReportsService) {}

  @Post()
  @ApiOperation({ summary: "Admin: generate the Complete User Report PDF and stream it back, optionally scoped to specific sections" })
  async generate(
    @CurrentUser("id") actorUserId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: { sections?: string[] },
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.service.generate(id, actorUserId, dto?.sections);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get("history")
  @ApiOperation({ summary: "Admin: list previously generated reports for this user (who generated them, and when)" })
  listExports(@Param("id", ParseUUIDPipe) id: string) {
    return this.service.listExports(id);
  }
}
