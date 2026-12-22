import { Module } from "@nestjs/common";
import { AffiliateService } from "./affiliate.service";
import { AffiliateController } from "./affiliate.controller";
import { AdminAffiliatesController } from "./admin-affiliates.controller";
import { MailModule } from "../mail/mail.module";
import { AuditLogModule } from "../audit-log/audit-log.module";

@Module({
  imports: [MailModule, AuditLogModule],
  providers: [AffiliateService],
  controllers: [AffiliateController, AdminAffiliatesController],
  exports: [AffiliateService],
})
export class AffiliateModule {}
