import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards, HttpCode, HttpStatus } from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { Throttle } from "@nestjs/throttler";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { SupportService } from "./support.service";
import { ContactSupportDto } from "./dto/contact-support.dto";

@ApiTags("Support")
@Controller()
export class SupportController {
  constructor(private service: SupportService) {}

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @OptionalAuth()
  @Post("support")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Submit a support ticket — anonymous from the marketing-site contact form, or attached to an account when called with a valid token (student Help & Support page)" })
  contact(@Body() dto: ContactSupportDto, @CurrentUser("id") userId?: string) {
    return this.service.createTicket(dto, userId);
  }

  @ApiBearerAuth()
  @Get("support/my-tickets")
  @ApiOperation({ summary: "My own submitted support tickets" })
  myTickets(@CurrentUser("id") userId: string) {
    return this.service.listForUser(userId);
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @Get("admin/support-tickets")
  @ApiOperation({ summary: "Admin: list support tickets, optionally filtered by status or userId" })
  adminList(@Query("status") status?: string, @Query("userId") userId?: string, @Query("page") page?: string, @Query("limit") limit?: string) {
    return this.service.adminList({ status, userId, page, limit });
  }

  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(Role.admin, Role.super_admin)
  @Patch("admin/support-tickets/:id")
  @ApiOperation({ summary: "Admin: mark a support ticket open/resolved" })
  adminUpdateStatus(@CurrentUser("id") actorId: string, @Param("id") id: string, @Body("status") status: "open" | "resolved") {
    return this.service.adminUpdateStatus(id, status, actorId);
  }
}
