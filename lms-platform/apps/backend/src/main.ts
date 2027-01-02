import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { ExpressAdapter, NestExpressApplication } from "@nestjs/platform-express";
import { ConfigService } from "@nestjs/config";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import helmet from "helmet";
import { json, urlencoded } from "express";
import { join } from "path";
import * as bcrypt from "bcryptjs";
import { AppModule } from "./app.module";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter";
import { TransformInterceptor } from "./common/interceptors/transform.interceptor";
import { LoggingInterceptor } from "./common/interceptors/logging.interceptor";
import { PrismaService } from "./modules/prisma/prisma.service";

// Optional — only activates if SENTRY_DSN is set AND @sentry/node is installed
// (`npm install @sentry/node`). Safe to leave unset; this is a no-op otherwise.
async function initErrorTracking() {
  if (!process.env.SENTRY_DSN) return;
  try {
    // Indirected through a variable so TypeScript doesn't require this
    // genuinely-optional package to be installed just to compile.
    const moduleName = "@sentry/node";
    const Sentry = await import(moduleName);
    Sentry.init({ dsn: process.env.SENTRY_DSN, environment: process.env.NODE_ENV });
    console.log("[PAII Backend] Sentry error tracking enabled");
  } catch {
    console.warn("SENTRY_DSN is set but @sentry/node isn't installed — run `npm install @sentry/node` to enable error reporting.");
  }
}

process.on("unhandledRejection", (reason) => {
  console.error("[PAII Backend] Unhandled promise rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[PAII Backend] Uncaught exception:", err);
  process.exit(1);
});

async function bootstrap() {
  await initErrorTracking();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(), {
    logger: ["error", "warn", "log", "debug"],
  });

  // Render (and most single-hop PaaS reverse proxies) sits in front of this
  // app, so without this Express's req.ip either collapses every client
  // into the proxy's own IP or trusts a spoofable X-Forwarded-For header —
  // either way, the IP-keyed login/register/password-reset throttles below
  // stop meaning anything. `1` trusts exactly the immediate proxy hop, not
  // the whole forwarded-for chain.
  app.set("trust proxy", 1);

  app.useStaticAssets(join(process.cwd(), "uploads"), { prefix: "/uploads" });

  // `verify` stashes the raw request body on `req.rawBody` — required by the
  // Stripe webhook handler (payments.controller.ts) to verify signatures,
  // since Stripe signs the exact raw bytes, not the re-serialized JSON body.
  app.use(json({ limit: "10mb", verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  app.use(urlencoded({ extended: true, limit: "10mb" }));

  const configService = app.get(ConfigService);
  const port = configService.get<number>("PORT", 4000);
  const apiPrefix = configService.get<string>("API_PREFIX", "api/v1");
  const nodeEnv = configService.get<string>("NODE_ENV", "development");
  const frontendUrlRaw = configService.get<string>("FRONTEND_URL");
  if (!frontendUrlRaw && nodeEnv === "production") {
    console.error(
      "[PAII Backend] FRONTEND_URL is not set in production — falling back to http://localhost:3001, " +
      "which will break CORS, CSP, and every email link that points back at the frontend.",
    );
  }
  const frontendUrl = frontendUrlRaw || "http://localhost:3001";
  const corsOrigins = configService.get<string>("CORS_ORIGINS", frontendUrl);
  const allowedOrigins = corsOrigins.split(",").map((u) => u.trim()).filter(Boolean);

  // Security headers
  app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    hsts: nodeEnv === "production"
      ? { maxAge: 31536000, includeSubDomains: true, preload: true }
      : false,
    contentSecurityPolicy: nodeEnv === "production"
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "https:"],
            connectSrc: ["'self'", ...allowedOrigins],
            fontSrc: ["'self'", "https:"],
            objectSrc: ["'none'"],
            frameSrc: ["'none'"],
          },
        }
      : false,
  }));

  // CORS — always restrict to explicit allowed origins (never use `true`)
  app.enableCors({
    origin: (origin, callback) => {
      // Allow non-browser requests (server-to-server, curl) and allowed origins
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      // Passing an Error here makes the `cors` middleware call next(err),
      // which NestJS's default exception filter turns into a bare 500 —
      // callback(null, false) is the correct rejection: no ACAO header is
      // set, so the browser itself blocks the response (the real CORS
      // enforcement point), and the server still answers cleanly.
      callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Refresh-Token"],
    exposedHeaders: ["X-Access-Token", "Content-Disposition"],
  });

  // API versioning
  app.setGlobalPrefix(apiPrefix);

  // Global pipes
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    })
  );

  // Global filters & interceptors
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(
    new LoggingInterceptor(),
    new TransformInterceptor(),
  );

  // Swagger (non-production)
  if (nodeEnv !== "production") {
    const config = new DocumentBuilder()
      .setTitle("PAII LMS API")
      .setDescription("Professional Artificial Intelligence Institute — LMS Platform API")
      .setVersion("1.0")
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup(`${apiPrefix}/docs`, app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  // On a deploy the host sends SIGTERM to the old server. Without this, Node
  // ignores it inside the container and the old server holds its database
  // connections until it is killed, while the new one is asking for its own.
  app.enableShutdownHooks(["SIGTERM", "SIGINT"]);

  await app.listen(port);
  console.log(`[PAII Backend] running on http://localhost:${port}/${apiPrefix}`);
  if (nodeEnv !== "production") {
    console.log(`[PAII Backend] Swagger at http://localhost:${port}/${apiPrefix}/docs`);
  }

  // Auto-create super admin if env vars are provided and no admin exists yet
  const adminEmail    = process.env.SUPER_ADMIN_EMAIL;
  const adminPassword = process.env.SUPER_ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    try {
      const prisma = app.get(PrismaService);
      const existing = await prisma.user.findUnique({ where: { email: adminEmail } });
      if (!existing) {
        await prisma.user.create({
          data: {
            email:          adminEmail,
            password_hash:  await bcrypt.hash(adminPassword, 12),
            role:           "super_admin",
            email_verified: true,
            profile: { create: { first_name: "PAII", last_name: "Admin", display_name: "PAII Administrator" } },
          },
        });
        console.log(`[PAII Bootstrap] Super admin created: ${adminEmail}`);
      }
    } catch (e) {
      console.error("[PAII Bootstrap] Failed to create super admin:", e);
    }
  } else {
    console.warn("[PAII Bootstrap] SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD not set — skipping auto-create.");
  }
}

bootstrap();
