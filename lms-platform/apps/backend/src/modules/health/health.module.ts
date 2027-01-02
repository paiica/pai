import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller";
import { SiteSettingsModule } from "../site-settings/site-settings.module";

@Module({ imports: [SiteSettingsModule], controllers: [HealthController] })
export class HealthModule {}
