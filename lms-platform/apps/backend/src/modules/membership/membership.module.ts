import { Module, forwardRef } from "@nestjs/common";
import { MembershipPlansService } from "./membership-plans.service";
import { MembershipPlansController } from "./membership-plans.controller";
import { MembershipBenefitsService } from "./membership-benefits.service";
import { MembershipBenefitsController } from "./membership-benefits.controller";
import { MembershipsService } from "./memberships.service";
import { MembershipsController } from "./memberships.controller";
import { MemberResourcesService } from "./member-resources.service";
import { MemberResourcesController } from "./member-resources.controller";
import { MemberOffersService } from "./member-offers.service";
import { MemberOffersController } from "./member-offers.controller";
import { AuditLogModule } from "../audit-log/audit-log.module";
import { MailModule } from "../mail/mail.module";
import { InstitutionsModule } from "../institutions/institutions.module";

@Module({
  imports: [AuditLogModule, MailModule, forwardRef(() => InstitutionsModule)],
  providers: [MembershipPlansService, MembershipBenefitsService, MembershipsService, MemberResourcesService, MemberOffersService],
  controllers: [MembershipPlansController, MembershipBenefitsController, MembershipsController, MemberResourcesController, MemberOffersController],
  exports: [MembershipPlansService, MembershipBenefitsService, MembershipsService, MemberResourcesService, MemberOffersService],
})
export class MembershipModule {}
