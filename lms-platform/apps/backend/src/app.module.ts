import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { ThrottlerModule } from "@nestjs/throttler";
import { ScheduleModule } from "@nestjs/schedule";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard } from "@nestjs/throttler";
import configuration from "./config/configuration";
import { PrismaModule } from "./modules/prisma/prisma.module";
import { AuthModule } from "./modules/auth/auth.module";
import { UsersModule } from "./modules/users/users.module";
import { UserReportsModule } from "./modules/user-reports/user-reports.module";
import { CoursesModule } from "./modules/courses/courses.module";
import { EnrollmentsModule } from "./modules/enrollments/enrollments.module";
import { ApplicationsModule } from "./modules/applications/applications.module";
import { ExamsModule } from "./modules/exams/exams.module";
import { CertificatesModule } from "./modules/certificates/certificates.module";
import { PaymentsModule } from "./modules/payments/payments.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { HealthModule } from "./modules/health/health.module";
import { LearningModule } from "./modules/learning/learning.module";
import { UploadsModule } from "./modules/uploads/uploads.module";
import { SiteSettingsModule } from "./modules/site-settings/site-settings.module";
import { PageBlocksModule } from "./modules/page-blocks/page-blocks.module";
import { NavigationModule } from "./modules/navigation/navigation.module";
import { FaqsModule } from "./modules/faqs/faqs.module";
import { GlossaryModule } from "./modules/glossary/glossary.module";
import { AiToolsModule } from "./modules/ai-tools/ai-tools.module";
import { CommunityEventsModule } from "./modules/community-events/community-events.module";
import { CareerProfilesModule } from "./modules/career-profiles/career-profiles.module";
import { LeadershipModule } from "./modules/leadership/leadership.module";
import { AccessReviewModule } from "./modules/access-review/access-review.module";
import { DataSubjectRequestsModule } from "./modules/data-subject-requests/data-subject-requests.module";
import { StatusModule } from "./modules/status/status.module";
import { PagesModule } from "./modules/pages/pages.module";
import { BlogPostsModule } from "./modules/blog-posts/blog-posts.module";
import { PrepCoursesModule } from "./modules/prep-courses/prep-courses.module";
import { PromoCodesModule } from "./modules/promo-codes/promo-codes.module";
import { OnlineToolsModule } from "./modules/online-tools/online-tools.module";
import { ExamSessionsModule } from "./modules/exam-sessions/exam-sessions.module";
import { ProctoringModule } from "./modules/proctoring/proctoring.module";
import { AiModule } from "./modules/ai/ai.module";
import { MailSchedulerModule } from "./modules/mail/mail-scheduler.module";
import { AffiliateModule } from "./modules/affiliate/affiliate.module";
import { EventsModule } from "./modules/events/events.module";
import { CartModule } from "./modules/cart/cart.module";
import { OrganizationsModule } from "./modules/organizations/organizations.module";
import { InstitutionsModule } from "./modules/institutions/institutions.module";
import { RevenueModule } from "./modules/revenue/revenue.module";
import { AuditLogModule } from "./modules/audit-log/audit-log.module";
import { AdminOverviewModule } from "./modules/admin-overview/admin-overview.module";
import { CurrencyModule } from "./modules/currency/currency.module";
import { SsoModule } from "./modules/sso/sso.module";
import { LeadsModule } from "./modules/leads/leads.module";
import { SupportModule } from "./modules/support/support.module";
import { MembershipModule } from "./modules/membership/membership.module";
import { ProfessorStudentsModule } from "./modules/professor-students/professor-students.module";
import { ProgramsModule } from "./modules/programs/programs.module";
import { TranscriptsModule } from "./modules/transcripts/transcripts.module";
import { LabsModule } from "./modules/labs/labs.module";
import { LanguagesModule } from "./modules/languages/languages.module";
import { TranslationsModule } from "./modules/translations/translations.module";
import { AppController } from "./app.controller";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      envFilePath: [".env.local", ".env"],
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.get<number>("throttle.ttl", 60) * 1000,
          limit: config.get<number>("throttle.limit", 100),
        },
      ],
    }),
    // Nightly jobs (certificate and enrollment expiry, reminders, photo and
    // token cleanup, lab sandbox reaper) run inside the API. With more than
    // one API instance each would run every job. Set RUN_SCHEDULED_JOBS=false
    // on the web service and run one copy of this image with it unset (for
    // example a Render background worker) to keep exactly one runner.
    ...(process.env.RUN_SCHEDULED_JOBS === "false" ? [] : [ScheduleModule.forRoot()]),
    PrismaModule,
    AuthModule,
    UsersModule,
    UserReportsModule,
    CoursesModule,
    EnrollmentsModule,
    ApplicationsModule,
    ExamsModule,
    CertificatesModule,
    PaymentsModule,
    NotificationsModule,
    HealthModule,
    LearningModule,
    UploadsModule,
    SiteSettingsModule,
    PageBlocksModule,
    NavigationModule,
    FaqsModule,
    GlossaryModule,
    AiToolsModule,
    CommunityEventsModule,
    CareerProfilesModule,
    LeadershipModule,
    AccessReviewModule,
    DataSubjectRequestsModule,
    StatusModule,
    PagesModule,
    BlogPostsModule,
    PrepCoursesModule,
    PromoCodesModule,
    OnlineToolsModule,
    ExamSessionsModule,
    ProctoringModule,
    AiModule,
    LanguagesModule,
    TranslationsModule,
    MailSchedulerModule,
    AffiliateModule,
    EventsModule,
    CartModule,
    OrganizationsModule,
    InstitutionsModule,
    RevenueModule,
    AuditLogModule,
    AdminOverviewModule,
    CurrencyModule,
    SsoModule,
    LeadsModule,
    SupportModule,
    MembershipModule,
    ProfessorStudentsModule,
    ProgramsModule,
    TranscriptsModule,
    LabsModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    // Default-deny: every route now requires a valid JWT unless explicitly
    // marked @Public() or @OptionalAuth() — closes the gap where a future
    // controller that forgets to apply JwtAuthGuard would otherwise be wide
    // open by default instead of closed by default. Audited every existing
    // controller first; every currently-public route already carries
    // @Public() (webhooks, SSO pre-auth redirects, health checks), so this
    // is additive hardening, not a behavior change for any real route today.
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule {}
