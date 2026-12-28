import { Controller, Get, Post, Put, Patch, Body, Param, Query, UseGuards, ParseUUIDPipe, HttpCode, HttpStatus } from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { Public } from "../../common/decorators/public.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { PrepCoursesService } from "./prep-courses.service";
import { SubmitAssignmentDto } from "../learning/dto/submit-assignment.dto";
import { CompleteLessonDto } from "../learning/dto/complete-lesson.dto";
import { UpdateProgressDto } from "../learning/dto/update-progress.dto";
import { SubmitQuizDto } from "../learning/dto/submit-quiz.dto";

@ApiTags("Prep Courses — Public")
@Controller("prep-courses")
export class PrepCoursesController {
  constructor(private service: PrepCoursesService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: "List all active prep courses" })
  findAll(@Query("lang") lang?: string, @Query("currency") currency?: string) {
    return this.service.findAll(lang, currency);
  }

  @Public()
  @Get("featured")
  @ApiOperation({ summary: "List featured prep courses for homepage" })
  findFeatured(@Query("lang") lang?: string, @Query("currency") currency?: string) {
    return this.service.findFeatured(lang, currency);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("my/enrollments")
  @ApiOperation({ summary: "Get my prep course enrollments" })
  async getMyEnrollments(@CurrentUser("id") userId: string) {
    return this.service.getMyEnrollments(userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("my/all-courses")
  @ApiOperation({ summary: "Get every course I have access to, including ones bundled free into a certification" })
  async getMyAllCourses(@CurrentUser("id") userId: string) {
    return this.service.getMyAllCourses(userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("my/member-discount")
  @ApiOperation({ summary: "Get my best course-purchase discount from held certifications" })
  async getMyMemberDiscount(@CurrentUser("id") userId: string) {
    return this.service.getMemberDiscount(userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("my/assignments")
  @ApiOperation({ summary: "Get all assignment lessons across my course enrollments" })
  async getMyAssignments(@CurrentUser("id") userId: string) {
    return this.service.getMyCourseAssignments(userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("my/course-grades")
  @ApiOperation({ summary: "Grade/completion breakdown for every course I'm enrolled in, certification-linked or standalone" })
  async getMyCourseGrades(@CurrentUser("id") userId: string) {
    return this.service.getMyCourseGrades(userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("my/course-grades/:courseId/certificate")
  @ApiOperation({ summary: "My completion certificate for one of my enrolled courses (only if passed)" })
  async getMyCourseCertificate(@Param("courseId", ParseUUIDPipe) courseId: string, @CurrentUser("id") userId: string) {
    return this.service.getMyCourseCertificate(userId, courseId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("learn/:enrollmentId")
  @ApiOperation({ summary: "Get course learn view (modules + lessons) for enrolled student" })
  getCourseLearnView(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @CurrentUser("id") userId: string,
  ) {
    return this.service.getCourseLearnView(enrollmentId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("learn/:enrollmentId/lesson/:lessonId")
  @ApiOperation({ summary: "Get lesson content for enrolled student" })
  getCourseLessonContent(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
  ) {
    return this.service.getCourseLessonContent(enrollmentId, lessonId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("learn/:enrollmentId/lesson/:lessonId/sublessons/:sublessonId")
  @ApiOperation({ summary: "Get sublesson content (opened contextually from within its parent lesson)" })
  getCourseSublessonContent(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @Param("sublessonId", ParseUUIDPipe) sublessonId: string,
    @CurrentUser("id") userId: string,
  ) {
    return this.service.getCourseSublessonContent(enrollmentId, lessonId, sublessonId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch("learn/:enrollmentId/lesson/:lessonId/progress")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Update video position / watch time (heartbeat)" })
  updateCourseLessonProgress(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
    @Body() dto: UpdateProgressDto,
  ) {
    return this.service.updateCourseLessonProgress(enrollmentId, lessonId, userId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("learn/:enrollmentId/lesson/:lessonId/complete")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Mark a prep-course lesson as completed" })
  completeCourseLesson(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
    @Body() dto: CompleteLessonDto,
  ) {
    return this.service.completeCourseLesson(enrollmentId, lessonId, userId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("learn/:enrollmentId/lesson/:lessonId/quiz-timer")
  @ApiOperation({ summary: "Timed quiz: the running attempt's clock (null when the quiz isn't timed)" })
  getCourseQuizTimer(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
  ) {
    return this.service.getCourseQuizTimer(enrollmentId, lessonId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("learn/:enrollmentId/lesson/:lessonId/quiz-timer")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Timed quiz: start an attempt's clock (or return the one already running)" })
  startCourseQuizTimer(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
  ) {
    return this.service.startCourseQuizTimer(enrollmentId, lessonId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("learn/:enrollmentId/lesson/:lessonId/quiz-submit")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Submit and grade a prep-course quiz lesson server-side" })
  submitCourseQuiz(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
    @Body() dto: SubmitQuizDto,
  ) {
    return this.service.submitCourseQuiz(enrollmentId, lessonId, userId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("learn/:enrollmentId/lesson/:lessonId/scorm-progress")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Report SCORM completion/score from the in-page bridge script" })
  updateCourseScormProgress(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
    @Body() dto: { completed: boolean; score?: number; cmi_snapshot: any },
  ) {
    return this.service.updateCourseScormProgress(enrollmentId, lessonId, userId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("learn/:enrollmentId/lesson/:lessonId/note")
  @ApiOperation({ summary: "Get my private note for a lesson" })
  getCourseNote(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
  ) {
    return this.service.getCourseNote(enrollmentId, lessonId, userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Put("learn/:enrollmentId/lesson/:lessonId/note")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Save my private note for a lesson" })
  upsertCourseNote(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
    @Body("content") content: string,
  ) {
    return this.service.upsertCourseNote(enrollmentId, lessonId, userId, content ?? "");
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("learn/:enrollmentId/lesson/:lessonId/ai-professor")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Ask the AI Professor about the current lesson" })
  chatWithCourseAiProfessor(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
    @Body() dto: { message: string; history?: { role: "user" | "assistant"; content: string }[] },
  ) {
    return this.service.chatWithCourseAiProfessor(enrollmentId, lessonId, userId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("learn/:enrollmentId/lesson/:lessonId/assignment/submit")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Submit an assignment (file URL or text)" })
  submitAssignment(
    @Param("enrollmentId", ParseUUIDPipe) enrollmentId: string,
    @Param("lessonId", ParseUUIDPipe) lessonId: string,
    @CurrentUser("id") userId: string,
    @Body() dto: SubmitAssignmentDto,
  ) {
    return this.service.submitCourseAssignment(enrollmentId, lessonId, userId, dto);
  }

  @Public()
  @Get("recommended-by-cert/:certificationId")
  @ApiOperation({ summary: "Get courses recommended for a certification" })
  getRecommendedByCert(@Param("certificationId") certificationId: string, @Query("currency") currency?: string) {
    return this.service.getRecommendedCoursesByCert(certificationId, currency);
  }

  @OptionalAuth()
  @Get("institution/:institutionId")
  @ApiOperation({ summary: "An institution's course catalog — public courses to anyone, private courses only to that institution's active members" })
  findByInstitution(@Param("institutionId") institutionId: string, @CurrentUser("id") userId?: string, @CurrentUser("role") role?: Role, @Query("lang") lang?: string, @Query("currency") currency?: string) {
    return this.service.findByInstitution(institutionId, userId, role, lang, currency);
  }

  @OptionalAuth()
  @Get(":slug")
  @ApiOperation({ summary: "Get prep course by slug — publicly listed courses are open to anyone; private/unlisted courses require the caller to teach it, be invited to it, or be an admin" })
  findOne(@Param("slug") slug: string, @CurrentUser("id") userId?: string, @CurrentUser("role") role?: Role, @Query("lang") lang?: string, @Query("currency") currency?: string) {
    return this.service.findBySlug(slug, userId, role, lang, currency);
  }
}
