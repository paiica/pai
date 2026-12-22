import { Module } from "@nestjs/common";
import { ExamsService } from "./exams.service";
import { ExamsController } from "./exams.controller";
import { MailModule } from "../mail/mail.module";
import { CertificatesModule } from "../certificates/certificates.module";
import { PrepCoursesModule } from "../prep-courses/prep-courses.module";
import { UploadsModule } from "../uploads/uploads.module";
import { AuditLogModule } from "../audit-log/audit-log.module";
import { SiteSettingsModule } from "../site-settings/site-settings.module";

@Module({
  imports: [MailModule, CertificatesModule, PrepCoursesModule, UploadsModule, AuditLogModule, SiteSettingsModule],
  providers: [ExamsService],
  controllers: [ExamsController],
  exports: [ExamsService],
})
export class ExamsModule {}
