import { Module } from "@nestjs/common";
import { ApplicationsService } from "./applications.service";
import { ApplicationsController } from "./applications.controller";
import { MailModule } from "../mail/mail.module";
import { AuditLogModule } from "../audit-log/audit-log.module";

@Module({
  imports: [MailModule, AuditLogModule],
  providers: [ApplicationsService],
  controllers: [ApplicationsController],
  exports: [ApplicationsService],
})
export class ApplicationsModule {}
