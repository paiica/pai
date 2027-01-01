import { Controller, Get } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { PrismaService } from "../prisma/prisma.service";
import { SiteSettingsService } from "../site-settings/site-settings.service";
import { Public } from "../../common/decorators/public.decorator";

type KeyStatus = "configured" | "not_configured" | "unknown";

@ApiTags("Health")
@Controller("health")
export class HealthController {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private settings: SiteSettingsService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: "Health check" })
  async check() {
    const [dbStatus, redisStatus, keys] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
      this.checkKeys(),
    ]);

    const services = {
      api: "ok",
      database: dbStatus,
      redis: redisStatus,
      // These call out to real APIs on every request, so we only confirm credentials
      // are present rather than making a live third-party call from a health endpoint.
      ...keys,
    };

    const degraded = dbStatus !== "ok" || redisStatus === "error";
    return {
      status: degraded ? "degraded" : "ok",
      timestamp: new Date().toISOString(),
      services,
    };
  }

  @Public()
  @Get("ping")
  @ApiOperation({ summary: "Liveness ping" })
  ping() {
    return { pong: true, timestamp: new Date().toISOString() };
  }

  private async checkDatabase(): Promise<"ok" | "error"> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return "ok";
    } catch {
      return "error";
    }
  }

  // Payments, storage and email accept keys from the server's environment or
  // from Settings → APIs, so look in both, by the same rules as
  // PaymentsService, UploadsService and MailService. Only whether a key
  // exists is ever reported, never the key.
  private async checkKeys(): Promise<Record<"stripe" | "s3" | "email", KeyStatus>> {
    let saved: Record<string, string> = {};
    let settingsRead = true;
    try {
      saved = await this.settings.getAll();
    } catch {
      settingsRead = false;
    }
    const env = (key: string) => this.config.get<string>(key) || "";
    // Without the saved settings a missing environment key proves nothing.
    const status = (found: boolean): KeyStatus =>
      found ? "configured" : settingsRead ? "not_configured" : "unknown";
    return {
      stripe: status(!!saved.stripe_secret_key || env("stripe.secretKey").length > 10),
      s3: status(
        !!(saved.s3_access_key_id || env("s3.accessKeyId")) &&
        !!(saved.s3_secret_access_key || env("s3.secretAccessKey")),
      ),
      email: status(!!(env("email.apiKey") || saved.resend_api_key)),
    };
  }

  private async checkRedis(): Promise<"ok" | "error" | "not_configured"> {
    if (!this.config.get<string>("redis.host")) return "not_configured";
    const { default: Redis } = await import("ioredis");
    const client = new Redis({
      host: this.config.get<string>("redis.host"),
      port: this.config.get<number>("redis.port"),
      password: this.config.get<string>("redis.password"),
      lazyConnect: true,
      connectTimeout: 1500,
      maxRetriesPerRequest: 0,
    });
    // The failure is reported in the response; without a listener ioredis
    // also logs it as an unhandled error.
    client.on("error", () => {});
    try {
      await client.connect();
      await client.ping();
      return "ok";
    } catch {
      return "error";
    } finally {
      client.disconnect();
    }
  }
}
