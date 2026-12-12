import { Module } from "@nestjs/common";
import { LeadershipController } from "./leadership.controller";
import { LeadershipService } from "./leadership.service";
import { PrismaModule } from "../prisma/prisma.module";
import { TranslationsModule } from "../translations/translations.module";

@Module({
  imports: [PrismaModule, TranslationsModule],
  controllers: [LeadershipController],
  providers: [LeadershipService],
})
export class LeadershipModule {}
