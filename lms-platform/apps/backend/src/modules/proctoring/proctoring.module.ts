import { Module } from "@nestjs/common";
import { ProctoringService } from "./proctoring.service";
import { ProctoringController } from "./proctoring.controller";
import { AuditLogModule } from "../audit-log/audit-log.module";

@Module({
  imports: [AuditLogModule],
  providers: [ProctoringService],
  controllers: [ProctoringController],
})
export class ProctoringModule {}
