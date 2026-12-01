import { Module } from "@nestjs/common";
import { EventsService } from "./events.service";
import { EventsController } from "./events.controller";
import { AdminEventsController } from "./admin-events.controller";
import { MailModule } from "../mail/mail.module";
import { TranslationsModule } from "../translations/translations.module";
import { CurrencyModule } from "../currency/currency.module";

@Module({
  imports: [MailModule, TranslationsModule, CurrencyModule],
  providers: [EventsService],
  controllers: [EventsController, AdminEventsController],
  exports: [EventsService],
})
export class EventsModule {}
