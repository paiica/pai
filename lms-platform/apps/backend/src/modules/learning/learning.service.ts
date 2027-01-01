import {
  Injectable, NotFoundException, ForbiddenException, BadRequestException, Logger,
} from "@nestjs/common";

const completionLogger = new Logger("CourseCompletion");
import { PrismaService } from "../prisma/prisma.service";
import { checkTimedSubmission, quizTimerView, startQuizAttempt } from "../../common/utils/quiz-timer";
import { NotificationsService } from "../notifications/notifications.service";
import { AiService } from "../ai/ai.service";
import { stripHtmlExcerpt } from "../content-import/rise-html-blocks";
import { pickResumeLesson } from "./resume-lesson";
import { CompleteLessonDto } from "./dto/complete-lesson.dto";
import { SubmitQuizDto } from "./dto/submit-quiz.dto";
import { SubmitAssignmentDto } from "./dto/submit-assignment.dto";
import { UpdateProgressDto } from "./dto/update-progress.dto";
import { CurrencyService } from "../currency/currency.service";
import { STUDENT_VISIBLE_COURSE_STATUSES, recordCourseCompletionIfDone, newLessonsSinceCompletion, countedLessonWhereFor, addedAfterStart } from "../../common/utils/required-course-progress";

@Injectable()
export class LearningService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private aiService: AiService,
    private currencyService: CurrencyService,
  ) {}

  // ─── Course Access ────────────────────────────────────────────────────

  // `allowCompleted` lets a student who's already finished (and passed) their
  // certification still open lesson content and their own notes — otherwise
  // getCourseOutline (no status filter) lists every module/lesson as if
  // accessible, but this check would silently 403 the moment they clicked
  // into one, since completing a certification doesn't mean every bundled
  // required-course lesson was actually opened. Left false (the original,
  // stricter behavior) for anything that writes new progress/submissions —
  // whether a completed student should be able to re-submit a quiz or
  // assignment is a separate question from whether they can review content.
  private async assertEnrollment(enrollmentId: string, userId: string, allowCompleted = false) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        id: enrollmentId,
        user_id: userId,
        status: allowCompleted ? { in: ["active", "completed"] } : "active",
      },
    });
    if (!enrollment) throw new ForbiddenException("No active enrollment found");
    return enrollment;
  }

  // Same ownership check as getLessonContent/chatWithAiProfessor — a valid
  // enrollment alone isn't enough, since a student always has SOME active
  // enrollment; without also confirming the lesson's module belongs to that
  // enrollment's certification (or one of its free required courses), any
  // enrollment ID could be paired with any lesson ID to record progress on
  // content never purchased.
  private async assertLessonBelongsToCertification(lessonId: string, certificationId: string) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      select: { module: { select: { certification_id: true, course_id: true } } },
    });
    if (!lesson) throw new NotFoundException("Lesson not found");

    const belongsToCert = lesson.module.certification_id === certificationId;
    let belongsToFreeLinkedCourse = false;
    if (!belongsToCert && lesson.module.course_id) {
      const rec = await this.prisma.courseCertRecommendation.findUnique({
        where: {
          course_id_certification_id: { course_id: lesson.module.course_id, certification_id: certificationId },
        },
      });
      belongsToFreeLinkedCourse = !!rec && rec.is_required && rec.is_free;
    }
    if (!belongsToCert && !belongsToFreeLinkedCourse) {
      throw new ForbiddenException("Lesson is not part of your enrollment");
    }
  }

  async getCourseOutline(enrollmentId: string, userId: string, currency?: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, user_id: userId },
      include: {
        certification: {
          include: {
            modules: {
              where: { is_published: true },
              orderBy: { sort_order: "asc" },
              include: {
                // visible_in_structure excludes Sublessons — a secondary
                // content layer reached only through a contextual link
                // inside a Lesson, never listed in the main navigation.
                lessons: {
                  where: { is_published: true, visible_in_structure: true },
                  orderBy: { sort_order: "asc" },
                  select: {
                    id: true, title: true, type: true,
                    duration_minutes: true, is_free_preview: true,
                    due_date: true,
                  },
                },
              },
            },
          },
        },
        lesson_progress: { select: { lesson_id: true, completed: true, quiz_score: true, last_position: true } },
        exam_attempts: { orderBy: { started_at: "desc" }, take: 1 },
        certificate: { select: { id: true, certificate_number: true, issued_at: true } },
      },
    });
    if (!enrollment) throw new NotFoundException("Enrollment not found");

    const completedLessonIds = new Set(
      enrollment.lesson_progress.filter((lp) => lp.completed).map((lp) => lp.lesson_id)
    );
    const progressMap = new Map(enrollment.lesson_progress.map((lp) => [lp.lesson_id, lp]));

    // Required courses (set from the certification's Prep Courses tab) —
    // "recommended" (not required) courses never appear here or count
    // toward totals; they're a separate, purely optional section. Free
    // required courses merge their content directly into this player;
    // paid ones are shown as a locked purchase card instead, tracked via
    // their own separate CourseEnrollment.
    const requiredRows = await this.prisma.courseCertRecommendation.findMany({
      where: { certification_id: enrollment.certification_id, is_required: true },
      include: { course: { select: { id: true, title: true, slug: true, price: true, regional_prices: true, status: true, sort_order: true, ai_professor_enabled: true } } },
      // The certification's recommended course order (the arrows on its
      // Prep Courses tab), then title so equal numbers stay predictable.
      orderBy: [{ sort_order: "asc" }, { course: { title: "asc" } }],
    });
    // Archiving a course hides it from the catalogue, but never takes it away
    // from students who already have it — the same as a direct enrollment
    // (getMyEnrollments has no status filter). Drafts stay hidden.
    const requiredCourses = requiredRows
      .filter((r) => (STUDENT_VISIBLE_COURSE_STATUSES as string[]).includes(r.course.status))
      .map((r) => ({ ...r.course, is_free: r.is_free }))
      // Position in that order across ALL required courses (free and paid),
      // shown as "Course 2 of 4" and used for the guided "Recommended next".
      .map((c, i, all) => ({ ...c, sequence: i + 1, sequence_total: all.length }));
    const freeCourses = requiredCourses.filter((c) => c.is_free);
    const paidCourses = requiredCourses.filter((c) => !c.is_free);

    // Modules attached directly to the certification, plus modules from
    // every free required course — merged, not either/or, since a
    // certification can carry its own native content (e.g. a wrap-up quiz)
    // in addition to bundled courses that supply the bulk of the curriculum.
    let rawModules = enrollment.certification.modules;
    if (freeCourses.length > 0) {
      const perCourse = await Promise.all(
        freeCourses.map((c) =>
          this.prisma.module.findMany({
            where: { course_id: c.id, is_published: true },
            orderBy: { sort_order: "asc" },
            include: {
              lessons: {
                where: { is_published: true, visible_in_structure: true },
                orderBy: { sort_order: "asc" },
                select: {
                  id: true, title: true, type: true,
                  duration_minutes: true, is_free_preview: true,
                  due_date: true, added_at: true,
                },
              },
            },
          }).then((mods) => mods.map((m) => ({ ...m, _source_course_id: c.id })))
        )
      );
      rawModules = [...rawModules, ...perCourse.flat()] as any;
    }

    // For each free course the student has finished: lessons added since,
    // shown as "This course has been updated" until they go through them.
    // Progress is read by student and lesson, so lessons done in the
    // course's own player count too.
    const linkedCourseUpdates = new Map<string, { completed_at: Date | null; new_lessons_since_completion: number }>();
    if (freeCourses.length > 0) {
      const lessonsByCourse = new Map<string, string[]>();
      for (const m of rawModules as any[]) {
        if (!m._source_course_id) continue;
        const ids = lessonsByCourse.get(m._source_course_id) ?? [];
        ids.push(...m.lessons.map((l: any) => l.id));
        lessonsByCourse.set(m._source_course_id, ids);
      }
      const allIds = [...lessonsByCourse.values()].flat();
      const [completions, doneRows] = await Promise.all([
        this.prisma.courseCompletion.findMany({
          where: { user_id: userId, course_id: { in: freeCourses.map((c) => c.id) } },
          select: { course_id: true, completed_at: true },
        }),
        allIds.length
          ? this.prisma.lessonProgress.findMany({
              where: { user_id: userId, completed: true, lesson_id: { in: allIds } },
              select: { lesson_id: true },
              distinct: ["lesson_id"],
            })
          : Promise.resolve([] as { lesson_id: string }[]),
      ]);
      const done = new Set(doneRows.map((r) => r.lesson_id));
      const completedAt = new Map(completions.map((c) => [c.course_id, c.completed_at]));
      for (const c of freeCourses) {
        const ids = lessonsByCourse.get(c.id) ?? [];
        const at = completedAt.get(c.id) ?? null;
        linkedCourseUpdates.set(c.id, {
          completed_at: at,
          new_lessons_since_completion: newLessonsSinceCompletion({ total: ids.length, done: ids.filter((id) => done.has(id)).length }, !!at),
        });
      }
    }

    // Completion and "where they stopped" are read by student and lesson,
    // whichever player recorded them: a free required course's lessons can
    // be done in that course's own player, whose rows carry the course
    // enrollment's id rather than this one's.
    const outlineLessonIds: string[] = rawModules.flatMap((m: any) => m.lessons.map((l: any) => l.id));
    const userProgress = outlineLessonIds.length
      ? await this.prisma.lessonProgress.findMany({
          where: { user_id: userId, lesson_id: { in: outlineLessonIds } },
          select: { lesson_id: true, completed: true, updated_at: true, started_at: true },
        })
      : [];
    for (const p of userProgress) if (p.completed) completedLessonIds.add(p.lesson_id);
    const resumeLessonId = pickResumeLesson(outlineLessonIds, userProgress);

    // New-lessons rule: when the student started each bundled course (their
    // first opened lesson in it), so lessons added after that are flagged
    // "New, recommended" — shown, but not counted against them.
    const startedByCourse = new Map<string, Date>();
    const courseOfLesson = new Map<string, string>();
    for (const m of rawModules as any[]) if (m._source_course_id) for (const l of m.lessons) courseOfLesson.set(l.id, m._source_course_id);
    for (const p of userProgress) {
      const cid = courseOfLesson.get(p.lesson_id);
      if (!cid) continue;
      const prev = startedByCourse.get(cid);
      if (!prev || p.started_at < prev) startedByCourse.set(cid, p.started_at);
    }

    const modules = rawModules.map((mod: any) => ({
      ...mod,
      lessons: mod.lessons.map((lesson: any) => ({
        ...lesson,
        completed: completedLessonIds.has(lesson.id),
        progress: progressMap.get(lesson.id) ?? null,
        is_new_for_you: !!mod._source_course_id && !completedLessonIds.has(lesson.id)
          && addedAfterStart(startedByCourse.get(mod._source_course_id) ?? null, lesson.added_at, mod.added_at),
      })),
      completed_count: mod.lessons.filter((l: any) => completedLessonIds.has(l.id)).length,
      total_count: mod.lessons.length,
    }));

    // Paid required courses aren't merged in — tell the frontend whether the
    // student already purchased each one (and their progress there) so it
    // can render a locked/Buy card vs. a Continue link out to that course's
    // own player.
    let lockedCourses: any[] = [];
    if (paidCourses.length > 0) {
      const courseEnrollments = await this.prisma.courseEnrollment.findMany({
        where: { user_id: userId, course_id: { in: paidCourses.map((c) => c.id) } },
      });
      const byId = new Map(courseEnrollments.map((e) => [e.course_id, e]));
      lockedCourses = await Promise.all(paidCourses.map(async (c) => {
        const ce = byId.get(c.id);
        return {
          id: c.id, title: c.title, slug: c.slug, price: Number(c.price),
          sequence: c.sequence, sequence_total: c.sequence_total,
          resolved_price: await this.currencyService.resolvePrice(Number(c.price), null, c.regional_prices, currency),
          enrollment_id: ce?.id ?? null,
          progress_percentage: ce?.progress_percentage ?? 0,
          completed_at: ce?.completed_at ?? null,
        };
      }));
    }

    // "What's new" notes for each bundled course, newest first.
    const courseUpdates = freeCourses.length
      ? await this.prisma.courseUpdate.findMany({
          where: { course_id: { in: freeCourses.map((c) => c.id) } },
          orderBy: { published_on: "desc" },
          select: { id: true, course_id: true, summary: true, published_on: true },
        })
      : [];

    return {
      enrollment: {
        id: enrollment.id,
        status: enrollment.status,
        progress_percentage: enrollment.progress_percentage,
        enrolled_at: enrollment.enrolled_at,
        expires_at: enrollment.expires_at,
      },
      certification: {
        id: enrollment.certification.id,
        title: enrollment.certification.title,
        acronym: enrollment.certification.acronym,
        badge_icon: enrollment.certification.badge_icon,
        passing_score: enrollment.certification.passing_score,
        ai_professor_enabled: enrollment.certification.ai_professor_enabled,
      },
      linked_courses: freeCourses.map((c) => ({
        id: c.id, title: c.title, slug: c.slug, ai_professor_enabled: c.ai_professor_enabled,
        sequence: c.sequence, sequence_total: c.sequence_total,
        ...(linkedCourseUpdates.get(c.id) ?? { completed_at: null, new_lessons_since_completion: 0 }),
        updates: courseUpdates.filter((u) => u.course_id === c.id).slice(0, 5).map(({ course_id: _c, ...u }) => u),
      })),
      locked_courses: lockedCourses,
      modules,
      // Where "Continue" takes the student; null once every lesson is done.
      resume_lesson_id: resumeLessonId,
      last_attempt: enrollment.exam_attempts[0] ?? null,
      certificate: enrollment.certificate ?? null,
    };
  }

  async getLessonContent(enrollmentId: string, lessonId: string, userId: string) {
    await this.assertEnrollment(enrollmentId, userId, true);

    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: {
        resources: true,
        quiz_questions: {
          orderBy: { sort_order: "asc" },
          select: {
            id: true, question_text: true, question_type: true,
            options: true, points: true, sort_order: true,
            // Do NOT expose correct_index to student
          },
        },
        module: {
          select: {
            id: true, title: true, sort_order: true,
            certification_id: true,
            course_id: true,
            certification: { select: { id: true, passing_score: true } },
          },
        },
      },
    });
    if (!lesson) throw new NotFoundException("Lesson not found");

    // The module may belong directly to a certification OR to one of its
    // free required courses (paid required courses are never accessed
    // through this certification-track endpoint — they have their own
    // CourseEnrollment and their own player, gated on actual purchase).
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId },
      include: {
        certification: { select: { id: true, passing_score: true } },
      },
    });
    if (!enrollment) throw new ForbiddenException("Enrollment not found");

    const certId = enrollment.certification.id;
    const belongsToCert = lesson.module.certification_id === certId;
    let belongsToFreeLinkedCourse = false;
    if (!belongsToCert && lesson.module.course_id) {
      const rec = await this.prisma.courseCertRecommendation.findUnique({
        where: {
          course_id_certification_id: { course_id: lesson.module.course_id, certification_id: certId },
        },
      });
      belongsToFreeLinkedCourse = !!rec && rec.is_required && rec.is_free;
    }
    if (!belongsToCert && !belongsToFreeLinkedCourse) {
      throw new ForbiddenException("Lesson is not part of your enrollment");
    }

    // Attach cert-level passing score onto the lesson's module for the client
    (lesson.module as any).certification = lesson.module.certification ?? {
      id: certId,
      passing_score: enrollment.certification.passing_score,
    };

    // Load student's progress for this lesson, recording that they opened
    // it: touching the row's updated_at is what "Continue" goes by to bring
    // them back here (see resume-lesson.ts). Never a completion.
    const progress = await this.prisma.lessonProgress.upsert({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      create: { user_id: userId, enrollment_id: enrollmentId, lesson_id: lessonId },
      update: { updated_at: new Date() },
    });

    // Load assignment submission (+ full attempt history) if applicable
    let submission = null;
    let submissionAttempts: any[] = [];
    if (lesson.type === "assignment") {
      submissionAttempts = await this.prisma.assignmentSubmission.findMany({
        where: { lesson_id: lessonId, user_id: userId },
        include: { files: true },
        orderBy: { attempt_number: "asc" },
      });
      submission = submissionAttempts.find((a) => a.is_latest) ?? null;
    }

    // Determine next/prev lessons in the module — sublessons are excluded
    // (visible_in_structure) since they're never part of the primary
    // lesson-to-lesson flow.
    const siblings = await this.prisma.lesson.findMany({
      where: { module_id: lesson.module_id, is_published: true, visible_in_structure: true },
      orderBy: { sort_order: "asc" },
      select: { id: true, title: true, sort_order: true, type: true },
    });
    const currentIdx = siblings.findIndex((s) => s.id === lessonId);

    // The parent lesson's own sublessons — sent along so the reader can
    // resolve a `data-sublesson-link` click without a second round trip,
    // and so "Insert Sublesson Link" pickers elsewhere have a source list.
    const sublessons = await this.prisma.lesson.findMany({
      where: { parent_lesson_id: lessonId },
      orderBy: { sort_order: "asc" },
      select: { id: true, title: true, sublesson_kind: true, available_via_link: true, open_behavior: true },
    });

    return {
      lesson,
      progress: progress ?? null,
      submission,
      submission_attempts: submissionAttempts,
      sublessons,
      navigation: {
        prev: siblings[currentIdx - 1] ?? null,
        next: siblings[currentIdx + 1] ?? null,
        position: currentIdx + 1,
        total: siblings.length,
      },
    };
  }

  // A Sublesson isn't independently enrolled in — access is inherited
  // entirely from its PARENT lesson (same certification/free-linked-course
  // check as getLessonContent above). Records a view (LessonProgress row,
  // completed: false unless already completed) when the sublesson has
  // track_views on — this is what satisfies a sublesson_required gate on
  // the parent, and is intentionally NOT a completion.
  async getSublessonContent(enrollmentId: string, parentLessonId: string, sublessonId: string, userId: string) {
    // Reuses all of getLessonContent's access-check logic by calling it for
    // the parent first — if the student can't see the parent, they can't
    // see any of its sublessons either.
    await this.getLessonContent(enrollmentId, parentLessonId, userId);

    const sublesson = await this.prisma.lesson.findFirst({
      where: { id: sublessonId, parent_lesson_id: parentLessonId },
      include: { resources: true },
    });
    if (!sublesson) throw new NotFoundException("Sublesson not found");
    if (!sublesson.available_via_link) throw new ForbiddenException("This sublesson isn't available");

    if (sublesson.track_views) {
      const existing = await this.prisma.lessonProgress.findUnique({
        where: { user_id_lesson_id: { user_id: userId, lesson_id: sublessonId } },
      });
      if (!existing) {
        await this.prisma.lessonProgress.create({
          data: { user_id: userId, enrollment_id: enrollmentId, lesson_id: sublessonId, completed: false },
        });
      }
    }

    return { sublesson, parent_lesson_id: parentLessonId };
  }

  // ─── Notes ────────────────────────────────────────────────────────────
  // A student's private per-lesson notes — one row per user+lesson, never
  // visible to instructors/admins.

  async getNote(enrollmentId: string, lessonId: string, userId: string) {
    await this.assertEnrollment(enrollmentId, userId, true);
    const note = await this.prisma.lessonNote.findUnique({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
    });
    return { content: note?.content ?? "" };
  }

  async upsertNote(enrollmentId: string, lessonId: string, userId: string, content: string) {
    await this.assertEnrollment(enrollmentId, userId, true);
    const note = await this.prisma.lessonNote.upsert({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      create: { user_id: userId, lesson_id: lessonId, content },
      update: { content },
    });
    return { content: note.content };
  }

  // ─── AI Professor ─────────────────────────────────────────────────────

  async chatWithAiProfessor(
    enrollmentId: string,
    lessonId: string,
    userId: string,
    dto: { message: string; history?: { role: "user" | "assistant"; content: string }[] },
  ) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, user_id: userId, status: { in: ["active", "completed"] } },
      include: {
        certification: { select: { id: true, title: true, ai_professor_enabled: true } },
      },
    });
    if (!enrollment) throw new ForbiddenException("No active enrollment found");

    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      select: {
        title: true, content_body: true,
        module: {
          select: {
            certification_id: true, course_id: true,
            course: { select: { title: true, ai_professor_enabled: true } },
          },
        },
      },
    });
    if (!lesson) throw new NotFoundException("Lesson not found");

    // Same ownership check as getLessonContent (free required courses bundle
    // their lessons into this same certification enrollment) — without it a
    // student could probe excerpts of lessons outside their enrollment via
    // this endpoint.
    const certId = enrollment.certification.id;
    const belongsToCert = lesson.module.certification_id === certId;
    let belongsToFreeLinkedCourse = false;
    if (!belongsToCert && lesson.module.course_id) {
      const rec = await this.prisma.courseCertRecommendation.findUnique({
        where: { course_id_certification_id: { course_id: lesson.module.course_id, certification_id: certId } },
      });
      belongsToFreeLinkedCourse = !!rec && rec.is_required && rec.is_free;
    }
    if (!belongsToCert && !belongsToFreeLinkedCourse) {
      throw new ForbiddenException("Lesson is not part of your enrollment");
    }

    // The toggle is set per certification AND per bundled course
    // independently (an admin can enable it on one without the other) — so
    // whichever one actually owns this lesson is the one that governs here.
    const aiProfessorEnabled = belongsToFreeLinkedCourse
      ? !!lesson.module.course?.ai_professor_enabled
      : !!enrollment.certification.ai_professor_enabled;
    if (!aiProfessorEnabled) {
      throw new BadRequestException("The AI Professor isn't enabled for this course.");
    }

    const courseTitle = belongsToFreeLinkedCourse
      ? (lesson.module.course?.title ?? enrollment.certification.title)
      : enrollment.certification.title;

    return this.aiService.chatWithAiProfessor({
      courseTitle,
      lessonTitle: lesson.title,
      lessonExcerpt: stripHtmlExcerpt(lesson.content_body),
      message: dto.message,
      history: dto.history ?? [],
    });
  }

  // ─── Progress ─────────────────────────────────────────────────────────

  async updateLessonProgress(enrollmentId: string, lessonId: string, userId: string, dto: UpdateProgressDto) {
    const enrollment = await this.assertEnrollment(enrollmentId, userId);
    await this.assertLessonBelongsToCertification(lessonId, enrollment.certification_id);
    return this.prisma.lessonProgress.upsert({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      create: {
        user_id: userId,
        enrollment_id: enrollmentId,
        lesson_id: lessonId,
        watch_seconds: dto.watch_seconds ?? 0,
        last_position: dto.last_position ?? 0,
      },
      update: {
        watch_seconds: dto.watch_seconds,
        last_position: dto.last_position,
        updated_at: new Date(),
      },
    });
  }

  async completeLesson(enrollmentId: string, lessonId: string, userId: string, dto: CompleteLessonDto) {
    const enrollment = await this.assertEnrollment(enrollmentId, userId);
    await this.assertLessonBelongsToCertification(lessonId, enrollment.certification_id);
    await this.assertRequiredSublessonsViewed(lessonId, userId);

    const progress = await this.prisma.lessonProgress.upsert({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      create: {
        user_id: userId,
        enrollment_id: enrollmentId,
        lesson_id: lessonId,
        completed: true,
        completed_at: new Date(),
        watch_seconds: dto.watch_seconds ?? 0,
        last_position: dto.last_position ?? 0,
      },
      update: {
        completed: true,
        completed_at: new Date(),
        watch_seconds: dto.watch_seconds,
        last_position: dto.last_position,
        updated_at: new Date(),
      },
    });

    await this.recalculateProgress(enrollmentId, userId);
    return progress;
  }

  // Sublesson completion is optional by default (spec: "Sublesson
  // completion should not be required unless explicitly configured") —
  // this only blocks completing the PARENT lesson when it has sublessons
  // explicitly marked sublesson_required, and only until the student has
  // opened each one (any LessonProgress row, not necessarily completed —
  // opening the contextual link is what "required" gates, not finishing
  // it, since it's supporting/contextual content, not a primary lesson).
  private async assertRequiredSublessonsViewed(lessonId: string, userId: string) {
    const required = await this.prisma.lesson.findMany({
      where: { parent_lesson_id: lessonId, sublesson_required: true },
      select: { id: true, title: true },
    });
    if (!required.length) return;
    const viewed = await this.prisma.lessonProgress.findMany({
      where: { user_id: userId, lesson_id: { in: required.map((s) => s.id) } },
      select: { lesson_id: true },
    });
    const viewedIds = new Set(viewed.map((v) => v.lesson_id));
    const missing = required.filter((s) => !viewedIds.has(s.id));
    if (missing.length) {
      throw new BadRequestException(
        `View ${missing.map((s) => `"${s.title}"`).join(", ")} before completing this lesson.`,
      );
    }
  }

  async updateScormProgress(
    enrollmentId: string,
    lessonId: string,
    userId: string,
    dto: { completed: boolean; score?: number; cmi_snapshot: any },
  ) {
    const enrollment = await this.assertEnrollment(enrollmentId, userId);
    await this.assertLessonBelongsToCertification(lessonId, enrollment.certification_id);

    const progress = await this.prisma.lessonProgress.upsert({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      create: {
        user_id: userId,
        enrollment_id: enrollmentId,
        lesson_id: lessonId,
        completed: dto.completed,
        completed_at: dto.completed ? new Date() : undefined,
        quiz_score: dto.score,
        scorm_data: dto.cmi_snapshot,
      },
      update: {
        completed: dto.completed,
        completed_at: dto.completed ? new Date() : undefined,
        quiz_score: dto.score,
        scorm_data: dto.cmi_snapshot,
        updated_at: new Date(),
      },
    });

    if (dto.completed) await this.recalculateProgress(enrollmentId, userId);
    return progress;
  }

  // ─── Assignment Grading ───────────────────────────────────────────────

  async completeGradedAssignment(enrollmentId: string, lessonId: string, userId: string) {
    await this.prisma.lessonProgress.upsert({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      create: {
        user_id: userId,
        enrollment_id: enrollmentId,
        lesson_id: lessonId,
        completed: true,
        completed_at: new Date(),
      },
      update: { completed: true, completed_at: new Date() },
    });
    await this.recalculateProgress(enrollmentId, userId);
  }

  private async recalculateProgress(enrollmentId: string, userId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        certification: {
          include: {
            // Same lessons the player lists (getCourseOutline).
            modules: {
              where: { is_published: true },
              include: {
                lessons: { where: { is_published: true, visible_in_structure: true }, select: { id: true } },
              },
            },
          },
        },
      },
    });
    if (!enrollment) return;

    const outlineLessonIds: string[] = enrollment.certification.modules.flatMap((m) => m.lessons.map((l) => l.id));
    // Same merge as getCourseOutline: lessons from FREE required courses
    // count toward the certification's total (they're tracked via this same
    // enrollment's LessonProgress). Paid required courses are tracked
    // separately, through their own CourseEnrollment — they don't factor
    // into this percentage at all.
    const freeRequired = await this.prisma.courseCertRecommendation.findMany({
      // Only courses the student can actually see in the player count toward
      // the percentage, or a draft course would hold it below 100% forever.
      where: { certification_id: enrollment.certification_id, is_required: true, is_free: true, course: { status: { in: [...STUDENT_VISIBLE_COURSE_STATUSES] } } },
      select: { course_id: true },
    });
    // A course the student has finished counts in full, even if lessons were
    // added to it afterwards (those show as an update, not as unfinished
    // work) — otherwise editing a course would knock finished students below
    // 100% and re-block their exam and certificate.
    let finishedCourseLessons = 0;
    if (freeRequired.length > 0) {
      const perCourse = await Promise.all(
        freeRequired.map(async (r) => {
          let finished = false;
          try {
            finished = await recordCourseCompletionIfDone(this.prisma, userId, r.course_id);
            if (!finished) {
              finished = !!(await this.prisma.courseCompletion.findUnique({
                where: { user_id_course_id: { user_id: userId, course_id: r.course_id } },
                select: { id: true },
              }));
            }
          } catch (err) {
            completionLogger.warn(`Course completion check failed for ${r.course_id}: ${(err as Error).message}`);
          }
          // Under the new-lessons rule: lessons added after the student
          // started this course don't count toward the percentage.
          const lessons = await this.prisma.lesson.findMany({ where: await countedLessonWhereFor(this.prisma, userId, r.course_id), select: { id: true } });
          return { lessons, finished };
        })
      );
      for (const c of perCourse) {
        if (c.finished) finishedCourseLessons += c.lessons.length;
        else outlineLessonIds.push(...c.lessons.map((l) => l.id));
      }
    }
    const totalLessons = outlineLessonIds.length + finishedCourseLessons;
    // Completed in whichever player recorded it — the outline reads progress
    // by student and lesson, so the percentage does too.
    const completedLessons = finishedCourseLessons + (outlineLessonIds.length
      ? (await this.prisma.lessonProgress.findMany({
          where: { user_id: userId, completed: true, lesson_id: { in: outlineLessonIds } },
          select: { lesson_id: true },
          distinct: ["lesson_id"],
        })).length
      : 0);
    const pct = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

    // Note: enrollment.status only moves to "completed" once the admin grants a
    // certificate after the proctored exam (see certificates.service.ts `issue()`).
    // Finishing lesson content just means the exam can now be booked — it must not
    // flip the same status the admin's certificate step-bar treats as "exam complete".
    await this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: {
        progress_percentage: pct,
        last_accessed_at: new Date(),
      },
    });

    if (pct === 100) {
      await this.notifications.create(
        userId,
        "course_completed",
        "Course content completed!",
        "You have completed all lessons. You can now take the certification exam.",
        { enrollment_id: enrollmentId }
      );
    }
  }

  // ─── Quiz Submission ──────────────────────────────────────────────────

  // ─── Timed quizzes (see common/utils/quiz-timer.ts) ───────────────────

  private async timedQuizLesson(enrollmentId: string, lessonId: string, userId: string) {
    const enrollment = await this.assertEnrollment(enrollmentId, userId);
    await this.assertLessonBelongsToCertification(lessonId, enrollment.certification_id);
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      select: { type: true, time_limit_minutes: true, max_attempts: true },
    });
    if (!lesson || lesson.type !== "quiz") throw new BadRequestException("Lesson is not a quiz");
    return lesson;
  }

  async getQuizTimer(enrollmentId: string, lessonId: string, userId: string) {
    const lesson = await this.timedQuizLesson(enrollmentId, lessonId, userId);
    if (!lesson.time_limit_minutes) return null;
    const progress = await this.prisma.lessonProgress.findUnique({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      select: { quiz_attempt_started_at: true },
    });
    return quizTimerView(lesson.time_limit_minutes, progress?.quiz_attempt_started_at);
  }

  async startQuizTimer(enrollmentId: string, lessonId: string, userId: string) {
    const lesson = await this.timedQuizLesson(enrollmentId, lessonId, userId);
    if (!lesson.time_limit_minutes) return null;
    return startQuizAttempt(this.prisma, {
      userId, lessonId,
      limitMinutes: lesson.time_limit_minutes,
      maxAttempts: lesson.max_attempts ?? 3,
      link: { enrollment_id: enrollmentId },
    });
  }

  async submitQuiz(enrollmentId: string, lessonId: string, userId: string, dto: SubmitQuizDto) {
    const enrollment = await this.assertEnrollment(enrollmentId, userId);
    await this.assertLessonBelongsToCertification(lessonId, enrollment.certification_id);

    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { quiz_questions: { orderBy: { sort_order: "asc" } } },
    });
    if (!lesson || lesson.type !== "quiz") throw new BadRequestException("Lesson is not a quiz");

    // Check attempt limits
    const existingProgress = await this.prisma.lessonProgress.findUnique({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
    });
    const attempts = existingProgress?.quiz_attempts ?? 0;
    const maxAttempts = lesson.max_attempts ?? 3;
    if (attempts >= maxAttempts) {
      throw new BadRequestException(`Maximum attempts (${maxAttempts}) reached`);
    }

    // Answers that arrive after the time limit (plus grace) don't count.
    const timing = checkTimedSubmission(lesson.time_limit_minutes, existingProgress?.quiz_attempt_started_at);
    const answers: Record<string, any> = timing.late ? {} : (dto.answers ?? {});

    // Auto-grade multiple choice and true/false
    let totalPoints = 0;
    let earnedPoints = 0;

    for (const q of lesson.quiz_questions) {
      totalPoints += q.points;
      if (q.question_type === "short_answer") continue; // manual grade
      const studentAnswer = answers[q.id];
      if (studentAnswer !== undefined && Number(studentAnswer) === q.correct_index) {
        earnedPoints += q.points;
      }
    }

    const scorePercent = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
    const passingScore = lesson.passing_score ?? 70;
    const passed = scorePercent >= passingScore;

    const progress = await this.prisma.lessonProgress.upsert({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      create: {
        user_id: userId,
        enrollment_id: enrollmentId,
        lesson_id: lessonId,
        completed: passed,
        completed_at: passed ? new Date() : null,
        quiz_score: scorePercent,
        quiz_passed: passed,
        quiz_attempts: 1,
      },
      update: {
        quiz_score: scorePercent,
        quiz_passed: passed,
        quiz_attempts: { increment: 1 },
        quiz_attempt_started_at: null,
        completed: passed,
        completed_at: passed ? new Date() : existingProgress?.completed_at,
        updated_at: new Date(),
      },
    });

    if (passed) await this.recalculateProgress(enrollmentId, userId);

    return {
      score: scorePercent,
      passed,
      passing_score: passingScore,
      earned_points: earnedPoints,
      total_points: totalPoints,
      attempts_used: attempts + 1,
      max_attempts: maxAttempts,
      timed_out: timing.late,
    };
  }

  // ─── Assignment Submission ────────────────────────────────────────────
  // Mirrors PrepCoursesService.submitCourseAssignment() (Course Builder's
  // assignment lesson type) — same attempt-history model, availability
  // window, late policy, and multi-file support. The one deliberate
  // difference: completion still only happens once an admin/professor
  // grades the submission (see gradeSubmission → completeGradedAssignment
  // in courses.service.ts), not on submit. Certification lesson completion
  // gates exam-booking eligibility, so marking a lesson "done" the moment an
  // ungraded assignment is submitted would let a student become
  // exam-eligible before anyone has actually reviewed their work — unlike a
  // Course, there's a real downstream consequence here, so this older,
  // stricter behavior is intentionally preserved.

  async submitAssignment(enrollmentId: string, lessonId: string, userId: string, dto: SubmitAssignmentDto) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, user_id: userId, status: "active" },
    });
    if (!enrollment) throw new ForbiddenException("No active enrollment found");

    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { include: { certification: { include: { instructors: true } } } } },
    });
    if (!lesson || lesson.type !== "assignment") throw new BadRequestException("Lesson is not an assignment");
    if (!lesson.module.certification_id || lesson.module.certification_id !== enrollment.certification_id) {
      throw new ForbiddenException("Lesson is not part of your enrollment");
    }

    const allFiles = dto.files?.length ? dto.files : (dto.file_url ? [{ file_url: dto.file_url, file_name: dto.file_name ?? "file", file_size: dto.file_size }] : []);
    if (allFiles.length === 0 && !dto.text_content) {
      throw new BadRequestException("Either file or text content is required");
    }
    if (allFiles.length > 0 && lesson.allow_file_upload === false) {
      throw new BadRequestException("This assignment does not accept file uploads");
    }
    if (dto.text_content && lesson.allow_text_response === false) {
      throw new BadRequestException("This assignment does not accept a text response");
    }
    const maxFiles = lesson.max_files ?? 1;
    if (allFiles.length > maxFiles) {
      throw new BadRequestException(`A maximum of ${maxFiles} file${maxFiles === 1 ? "" : "s"} is allowed for this assignment`);
    }
    if (lesson.accepted_file_types.length > 0) {
      for (const f of allFiles) {
        const ext = "." + (f.file_name.split(".").pop() ?? "").toLowerCase();
        if (!lesson.accepted_file_types.map((t) => t.toLowerCase()).includes(ext)) {
          throw new BadRequestException(`File type ${ext} is not accepted. Allowed: ${lesson.accepted_file_types.join(", ")}`);
        }
      }
    }
    const maxSizeBytes = (lesson.max_file_size_mb ?? 10) * 1024 * 1024;
    for (const f of allFiles) {
      if (f.file_size && f.file_size > maxSizeBytes) {
        throw new BadRequestException(`File "${f.file_name}" exceeds the ${lesson.max_file_size_mb ?? 10}MB limit for this assignment`);
      }
    }

    // ── Availability window + accept-submissions gate ─────────────────────
    const now = new Date();
    if (!lesson.accept_submissions) {
      throw new BadRequestException("Submissions are currently disabled for this assignment");
    }
    if (lesson.available_from && now < lesson.available_from) {
      throw new BadRequestException("This assignment is not yet open for submissions");
    }
    let isLate = false;
    if (lesson.due_date && now > lesson.due_date) {
      if (!lesson.allow_late_submissions) {
        throw new BadRequestException("The submission period for this assignment has closed");
      }
      if (lesson.late_submission_deadline && now > lesson.late_submission_deadline) {
        throw new BadRequestException("The late submission period for this assignment has closed");
      }
      isLate = true;
    }

    // ── Attempt cap (reuses the generic Lesson.max_attempts field also used
    //    by quizzes, rather than a hardcoded/assignment-specific constant) ─
    const priorAttempts = await this.prisma.assignmentSubmission.count({ where: { lesson_id: lessonId, user_id: userId } });
    const maxAttempts = lesson.max_attempts ?? 1;
    if (priorAttempts >= maxAttempts) {
      throw new BadRequestException(`Maximum of ${maxAttempts} submission attempt${maxAttempts === 1 ? "" : "s"} reached.`);
    }

    const primaryFile = allFiles[0];
    const extraFiles = allFiles.slice(1);

    const submission = await this.prisma.$transaction(async (tx) => {
      // Every submit is a NEW attempt row — never overwrites a prior one, so
      // attempt history is preserved.
      await tx.assignmentSubmission.updateMany({
        where: { lesson_id: lessonId, user_id: userId, is_latest: true },
        data: { is_latest: false },
      });
      return tx.assignmentSubmission.create({
        data: {
          lesson_id: lessonId,
          user_id: userId,
          enrollment_id: enrollmentId,
          file_url: primaryFile?.file_url,
          file_name: primaryFile?.file_name,
          file_size: primaryFile?.file_size,
          text_content: dto.text_content,
          status: "submitted",
          submitted_at: now,
          attempt_count: priorAttempts + 1,
          attempt_number: priorAttempts + 1,
          is_latest: true,
          is_late: isLate,
          files: extraFiles.length ? { createMany: { data: extraFiles.map((f) => ({ file_url: f.file_url, file_name: f.file_name, file_size: f.file_size })) } } : undefined,
        },
      });
    });

    // Mark lesson as in-progress (completed only when graded — see the note
    // on this method for why that gate matters here specifically).
    await this.prisma.lessonProgress.upsert({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      create: {
        user_id: userId,
        enrollment_id: enrollmentId,
        lesson_id: lessonId,
        completed: false,
      },
      update: { completed: false, completed_at: null, updated_at: new Date() },
    });

    // Notify instructors
    for (const instructor of (lesson.module.certification?.instructors ?? [])) {
      await this.notifications.create(
        instructor.user_id,
        "assignment_submitted",
        "New assignment submission",
        `A student submitted "${lesson.title}"${isLate ? " (late)" : ""}`,
        { lesson_id: lessonId, submission_id: submission.id }
      );
    }

    return submission;
  }

  // ─── My Assignments ───────────────────────────────────────────────────

  async getMyAssignments(userId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { user_id: userId, status: "active" },
      include: {
        certification: { select: { id: true, acronym: true, title: true } },
        assignment_submissions: {
          include: {
            lesson: { select: { id: true, title: true, due_date: true, max_score: true } },
          },
        },
      },
    });

    // Find all assignment-type lessons for active enrollments
    const certIds = enrollments.map((e) => e.certification_id);
    const assignmentLessons = await this.prisma.lesson.findMany({
      where: {
        type: "assignment",
        is_published: true,
        module: { certification_id: { in: certIds } },
      },
      include: {
        module: {
          select: {
            certification_id: true,
            certification: { select: { acronym: true, title: true } },
          },
        },
        assignment_submissions: {
          where: { user_id: userId, is_latest: true },
        },
      },
    });

    return assignmentLessons.map((lesson) => ({
      lesson_id: lesson.id,
      title: lesson.title,
      due_date: lesson.due_date,
      max_score: lesson.max_score,
      certification: lesson.module.certification,
      submission: lesson.assignment_submissions[0] ?? null,
    }));
  }

  // ─── Student Grades ───────────────────────────────────────────────────
  // One call for every certification enrollment the student has — the
  // Grades page used to fetch this per-enrollment (driven by a pill
  // switcher) and separately fetch course grades; now that Courses are
  // shown independently of any single certification (see
  // PrepCoursesService.getMyCourseGrades), this only needs to return each
  // certification's own native quiz/assignment content (lessons on its own
  // modules, not part of any Course) plus exam attempts — courses are
  // handled entirely on the course-grades endpoint instead of being merged
  // in here, so nothing is ever double-counted between the two.

  async getMyCertificationContent(userId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { user_id: userId },
      include: {
        certification: {
          select: {
            id: true, acronym: true, title: true, level: true,
            modules: {
              where: { course_id: null },
              include: {
                lessons: {
                  where: { type: { in: ["quiz", "assignment"] }, is_published: true },
                  select: { id: true, title: true, type: true, assessment_kind: true, max_score: true, passing_score: true },
                },
              },
            },
          },
        },
        lesson_progress: { where: { quiz_score: { not: null } } },
        assignment_submissions: { where: { grade: { not: null }, is_latest: true } },
        exam_attempts: { orderBy: { started_at: "desc" } },
      },
      orderBy: { enrolled_at: "desc" },
    });

    return enrollments.map((enrollment) => {
      const quizScores = enrollment.lesson_progress.reduce<Record<string, number>>((acc, lp) => {
        if (lp.quiz_score !== null) acc[lp.lesson_id] = lp.quiz_score;
        return acc;
      }, {});
      const assignmentGrades = enrollment.assignment_submissions.reduce<Record<string, { grade: number; feedback: string | null }>>((acc, s) => {
        if (s.grade !== null) acc[s.lesson_id] = { grade: s.grade, feedback: s.feedback };
        return acc;
      }, {});

      const nativeItems = enrollment.certification.modules.flatMap((m) =>
        m.lessons.map((l) => ({
          lesson_id: l.id,
          title: l.title,
          type: l.type,
          assessment_kind: l.assessment_kind,
          max_score: l.max_score,
          passing_score: l.passing_score,
          ...(l.type === "quiz"
            ? { score: quizScores[l.id] ?? null, passed: quizScores[l.id] !== undefined ? quizScores[l.id] >= (l.passing_score ?? 70) : null }
            : { grade: assignmentGrades[l.id]?.grade ?? null, feedback: assignmentGrades[l.id]?.feedback ?? null }
          ),
        }))
      );

      return {
        enrollment_id: enrollment.id,
        certification: {
          id: enrollment.certification.id,
          acronym: enrollment.certification.acronym,
          title: enrollment.certification.title,
          level: enrollment.certification.level,
        },
        native_items: nativeItems,
        exam_attempts: enrollment.exam_attempts,
      };
    });
  }
}
