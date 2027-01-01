export default () => ({
  nodeEnv: process.env.NODE_ENV || "development",
  port: parseInt(process.env.PORT || "4000", 10),
  apiPrefix: process.env.API_PREFIX || "api/v1",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3001",
  // The backend's own publicly-reachable base URL — needed as an absolute
  // redirect_uri for OIDC SSO (the identity provider redirects the user's
  // browser directly here). Nothing before this needed to self-reference.
  apiBaseUrl: process.env.API_BASE_URL || `http://localhost:${process.env.PORT || "4000"}/${process.env.API_PREFIX || "api/v1"}`,

  database: {
    url: process.env.DATABASE_URL,
  },

  // Optional: only the health check connects to Redis. Empty = not set up.
  redis: {
    host: process.env.REDIS_HOST || "",
    port: parseInt(process.env.REDIS_PORT || "6379", 10),
    password: process.env.REDIS_PASSWORD || undefined,
  },

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || (() => { throw new Error("JWT_ACCESS_SECRET environment variable is required"); })(),
    refreshSecret: process.env.JWT_REFRESH_SECRET || (() => { throw new Error("JWT_REFRESH_SECRET environment variable is required"); })(),
    accessExpiry: process.env.JWT_ACCESS_EXPIRY || "15m",
    refreshExpiry: process.env.JWT_REFRESH_EXPIRY || "7d",
  },

  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || "",
  },

  s3: {
    endpoint: process.env.S3_ENDPOINT || "",
    region: process.env.S3_REGION || "us-east-1",
    accessKeyId: process.env.S3_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "",
    bucketName: process.env.S3_BUCKET_NAME || "pai-lms-assets",
    // Only needed for S3-compatible providers (e.g. Cloudflare R2) whose
    // upload endpoint isn't also the public read URL.
    publicUrlBase: process.env.S3_PUBLIC_URL_BASE || "",
  },

  email: {
    apiKey: process.env.RESEND_API_KEY || "",
    from: process.env.EMAIL_FROM || "noreply@paii.ca",
    fromName: process.env.EMAIL_FROM_NAME || "Professional Artificial Intelligence Institute",
  },

  throttle: {
    ttl: parseInt(process.env.THROTTLE_TTL || "60", 10),
    limit: parseInt(process.env.THROTTLE_LIMIT || "100", 10),
  },

  openai: {
    apiKey: process.env.OPENAI_API_KEY || "",
  },

  e2b: {
    apiKey: process.env.E2B_API_KEY || "",
    // Empty = let the @e2b/code-interpreter SDK use its own built-in default
    // template (has the Jupyter/code-interpreter server + numpy/pandas/sklearn
    // preinstalled). Passing "base" here is WRONG — E2B's plain "base" template
    // is bare Ubuntu with no code-interpreter server, and runCode() fails against
    // it. Only set this once the custom template (torch/tensorflow-cpu/opencv/gym
    // preinstalled, see the labs rollout plan) is built and published.
    template: process.env.E2B_TEMPLATE || "",
  },
});
