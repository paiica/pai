import { Module } from "@nestjs/common";
import { ExamsService } from "./exams.service";
import { ExamsController } from "./exams.controller";
import { MailModule } from "../mail/mail.module";
import { CertificatesModule } from "../certificates/certificates.module";
import { PrepCoursesModule } from "../prep-courses/prep-courses.module";
import { UploadsModule } from "../uploads/uploads.module";

@Module({
  imports: [MailModule, CertificatesModule, PrepCoursesModule, UploadsModule],
  providers: [ExamsService],
  controllers: [ExamsController],
  exports: [ExamsService],
})
export class ExamsModule {}
