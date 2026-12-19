import { Module } from "@nestjs/common";
import { UserReportsService } from "./user-reports.service";
import { UserReportsController } from "./user-reports.controller";
import { UsersModule } from "../users/users.module";
import { AuditLogModule } from "../audit-log/audit-log.module";
import { UploadsModule } from "../uploads/uploads.module";

@Module({
  imports: [UsersModule, AuditLogModule, UploadsModule],
  providers: [UserReportsService],
  controllers: [UserReportsController],
})
export class UserReportsModule {}
