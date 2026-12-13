import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { AccessReviewService } from "./access-review.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";

@ApiTags("Access Review")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.admin, Role.super_admin)
@Controller("access-review")
export class AccessReviewController {
  constructor(private service: AccessReviewService) {}

  @Get("overview")
  @ApiOperation({ summary: "Quarterly access review: PAII staff roster + institution owner/admin rosters" })
  getOverview() {
    return this.service.getOverview();
  }

  @Get("history")
  @ApiOperation({ summary: "History of completed access reviews" })
  getHistory() {
    return this.service.getHistory();
  }

  @Post()
  @ApiOperation({ summary: "Record a completed access review" })
  logReview(@CurrentUser("id") userId: string, @Body("notes") notes: string) {
    return this.service.logReview(userId, notes ?? "");
  }
}
