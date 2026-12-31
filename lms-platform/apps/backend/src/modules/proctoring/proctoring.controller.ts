import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ProctoringService } from "./proctoring.service";
import { PROCTOR_ROLES } from "./proctoring-rules";

@ApiTags("Live proctoring")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("proctoring")
export class ProctoringController {
  constructor(private service: ProctoringService) {}

  // Connection servers for the live video (both sides).
  @Get("ice-servers")
  @ApiOperation({ summary: "STUN/TURN servers for the live proctoring video" })
  iceServers() {
    return this.service.iceServers();
  }

  // ── Student: exam room ────────────────────────────────────────────────────

  @Get("attempts/:attemptId/inbox")
  @ApiOperation({ summary: "Student: proctor warnings, pause/terminate state and video connection offers" })
  inbox(
    @CurrentUser("id") userId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Query("since") since?: string,
  ) {
    return this.service.studentInbox(userId, attemptId, since);
  }

  @Post("attempts/:attemptId/warnings/:actionId/ack")
  @ApiOperation({ summary: "Student: acknowledge a proctor's warning" })
  acknowledge(
    @CurrentUser("id") userId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Param("actionId", ParseUUIDPipe) actionId: string,
  ) {
    return this.service.acknowledgeWarning(userId, attemptId, actionId);
  }

  @Post("attempts/:attemptId/signals")
  @ApiOperation({ summary: "Student: answer a proctor's video connection offer" })
  studentSignal(
    @CurrentUser("id") userId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Body() dto: { proctor_id?: string; kind?: string; payload?: unknown },
  ) {
    return this.service.studentSignal(userId, attemptId, dto);
  }

  // ── Proctor ───────────────────────────────────────────────────────────────

  @Get("admin/sessions/:sessionId/live")
  @UseGuards(RolesGuard)
  @Roles(...PROCTOR_ROLES)
  @ApiOperation({ summary: "Proctor: every candidate in a session with live status, alerts and actions" })
  live(
    @CurrentUser("id") proctorId: string,
    @Param("sessionId", ParseUUIDPipe) sessionId: string,
    @Query("since") since?: string,
  ) {
    return this.service.liveSession(sessionId, proctorId, since);
  }

  @Get("admin/attempts/:attemptId/actions")
  @UseGuards(RolesGuard)
  @Roles(...PROCTOR_ROLES)
  @ApiOperation({ summary: "Proctor: warnings, pauses and termination recorded on an attempt" })
  actions(@Param("attemptId", ParseUUIDPipe) attemptId: string) {
    return this.service.attemptActions(attemptId);
  }

  @Post("admin/attempts/:attemptId/signals")
  @UseGuards(RolesGuard)
  @Roles(...PROCTOR_ROLES)
  @ApiOperation({ summary: "Proctor: offer a video connection to a candidate" })
  proctorSignal(
    @CurrentUser("id") proctorId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Body() dto: { kind?: string; payload?: unknown },
  ) {
    return this.service.proctorSignal(proctorId, attemptId, dto);
  }

  @Post("admin/attempts/:attemptId/warn")
  @UseGuards(RolesGuard)
  @Roles(...PROCTOR_ROLES)
  @ApiOperation({ summary: "Proctor: show a warning on the candidate's exam screen" })
  warn(
    @CurrentUser("id") proctorId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Body() dto: { message?: string },
  ) {
    return this.service.warn(proctorId, attemptId, dto?.message);
  }

  @Post("admin/attempts/:attemptId/pause")
  @UseGuards(RolesGuard)
  @Roles(...PROCTOR_ROLES)
  @ApiOperation({ summary: "Proctor: pause a candidate's exam (their timer stops)" })
  pause(
    @CurrentUser("id") proctorId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Body() dto: { message?: string },
  ) {
    return this.service.pause(proctorId, attemptId, dto?.message);
  }

  @Post("admin/attempts/:attemptId/resume")
  @UseGuards(RolesGuard)
  @Roles(...PROCTOR_ROLES)
  @ApiOperation({ summary: "Proctor: resume a paused exam" })
  resume(
    @CurrentUser("id") proctorId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
  ) {
    return this.service.resume(proctorId, attemptId);
  }

  @Post("admin/attempts/:attemptId/terminate")
  @UseGuards(RolesGuard)
  @Roles(...PROCTOR_ROLES)
  @ApiOperation({ summary: "Proctor: end a candidate's exam now (recorded as failed)" })
  terminate(
    @CurrentUser("id") proctorId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
    @Body() dto: { reason?: string },
  ) {
    return this.service.terminate(proctorId, attemptId, dto?.reason);
  }
}
