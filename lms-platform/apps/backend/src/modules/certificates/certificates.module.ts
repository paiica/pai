import { Module, forwardRef } from "@nestjs/common";
import { CertificatesService } from "./certificates.service";
import { CertificatesController } from "./certificates.controller";
import { MailModule } from "../mail/mail.module";
import { AuditLogModule } from "../audit-log/audit-log.module";
import { AdminPermissionGuard } from "../../common/guards/admin-permission.guard";
import { MembershipModule } from "../membership/membership.module";

@Module({
  imports: [MailModule, AuditLogModule, forwardRef(() => MembershipModule)],
  providers: [CertificatesService, AdminPermissionGuard],
  controllers: [CertificatesController],
  exports: [CertificatesService],
})
export class CertificatesModule {}
