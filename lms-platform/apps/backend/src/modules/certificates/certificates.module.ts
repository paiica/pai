import { Module } from "@nestjs/common";
import { CertificatesService } from "./certificates.service";
import { CertificatesController } from "./certificates.controller";
import { MailModule } from "../mail/mail.module";
import { AuditLogModule } from "../audit-log/audit-log.module";
import { AdminPermissionGuard } from "../../common/guards/admin-permission.guard";

@Module({
  imports: [MailModule, AuditLogModule],
  providers: [CertificatesService, AdminPermissionGuard],
  controllers: [CertificatesController],
  exports: [CertificatesService],
})
export class CertificatesModule {}
