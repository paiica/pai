import { Module } from "@nestjs/common";
import { CoursesService } from "./courses.service";
import { CoursesController } from "./courses.controller";
import { ProfCoursesController } from "./prof-courses.controller";
import { AdminCoursesController } from "./admin-courses.controller";
import { LearningModule } from "../learning/learning.module";
import { PrepCoursesModule } from "../prep-courses/prep-courses.module";
import { ContentImportModule } from "../content-import/content-import.module";
import { UploadsModule } from "../uploads/uploads.module";
import { AiModule } from "../ai/ai.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { TranslationsModule } from "../translations/translations.module";
import { CurrencyModule } from "../currency/currency.module";
import { MailModule } from "../mail/mail.module";

@Module({
  imports: [LearningModule, PrepCoursesModule, ContentImportModule, UploadsModule, AiModule, NotificationsModule, TranslationsModule, CurrencyModule, MailModule],
  providers: [CoursesService],
  controllers: [CoursesController, ProfCoursesController, AdminCoursesController],
  exports: [CoursesService],
})
export class CoursesModule {}
