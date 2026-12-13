import { Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { RevenueService } from "./revenue.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";

type SplitDto = { professor_percentage: number; paii_percentage: number };

@ApiTags("Revenue Sharing")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class RevenueController {
  constructor(private service: RevenueService) {}

  // ── PAII staff (admin app) ─────────────────────────────────────────────────

  @Get("admin/revenue/default-split")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: the global default professor/PAII split" })
  getDefaultSplit() {
    return this.service.adminGetDefaultSplit();
  }

  @Post("admin/revenue/default-split")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: set the global default split (must sum to 100)" })
  setDefaultSplit(@Body() dto: SplitDto) {
    return this.service.adminSetDefaultSplit(dto);
  }

  @Get("admin/revenue/rules")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: list professor/course-specific split overrides" })
  listRules() {
    return this.service.adminListRules();
  }

  @Put("admin/revenue/rules/professor/:professorUserId")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: set a professor-specific default split override" })
  setProfessorRule(@Param("professorUserId") professorUserId: string, @Body() dto: SplitDto) {
    return this.service.adminSetProfessorRule(professorUserId, dto);
  }

  @Put("admin/revenue/rules/course/:courseId")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: set a course-specific split override" })
  setCourseRule(@Param("courseId") courseId: string, @Body() dto: SplitDto) {
    return this.service.adminSetCourseRule(courseId, dto);
  }

  @Delete("admin/revenue/rules/:id")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: remove a split override (falls back to the next rule in resolution order)" })
  deleteRule(@Param("id") id: string) {
    return this.service.adminDeleteRule(id);
  }

  @Get("admin/revenue/transactions")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: revenue-share ledger for independent professor course sales" })
  listTransactions(@Query("professorUserId") professorUserId?: string, @Query("status") status?: string) {
    return this.service.adminListTransactions({ professorUserId, status });
  }

  @Post("admin/revenue/transactions/:id/mark-paid")
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Admin: mark a professor's share of a sale as paid out" })
  markPaid(@Param("id") id: string) {
    return this.service.adminMarkPaid(id);
  }

  // ── Professor (professors app) ──────────────────────────────────────────────

  @Get("prof/revenue")
  @UseGuards(RolesGuard)
  @Roles(Role.professor, Role.admin, Role.super_admin)
  @ApiOperation({ summary: "Professor: my earnings from my own course sales" })
  getMyEarnings(@CurrentUser("id") userId: string) {
    return this.service.getProfessorEarnings(userId);
  }
}
