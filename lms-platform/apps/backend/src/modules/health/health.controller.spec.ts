import { HealthController } from "./health.controller";

const mockConnect = jest.fn();
const mockRedis = jest.fn();
jest.mock("ioredis", () => ({
  __esModule: true,
  default: class {
    constructor(options: unknown) { mockRedis(options); }
    on() { return this; }
    connect() { return mockConnect(); }
    ping() { return Promise.resolve("PONG"); }
    disconnect() {}
  },
}));

describe("HealthController", () => {
  function controller({ env = {}, saved = {}, dbDown = false }: {
    env?: Record<string, string>; saved?: Record<string, string>; dbDown?: boolean;
  } = {}) {
    const down = () => Promise.reject(new Error("db down"));
    return new HealthController(
      { $queryRaw: jest.fn(() => (dbDown ? down() : Promise.resolve([1]))) } as any,
      { get: (key: string) => env[key] } as any,
      { getAll: jest.fn(() => (dbDown ? down() : Promise.resolve(saved))) } as any,
    );
  }

  beforeEach(() => {
    mockRedis.mockClear();
    mockConnect.mockReset().mockResolvedValue(undefined);
  });

  it("is ok, and never tries to connect, when no Redis is set up", async () => {
    const res = await controller().check();
    expect(res.status).toBe("ok");
    expect(res.services.redis).toBe("not_configured");
    expect(mockRedis).not.toHaveBeenCalled();
  });

  it("is degraded when a Redis that was set up doesn't answer", async () => {
    mockConnect.mockRejectedValue(new Error("ECONNREFUSED"));
    const res = await controller({ env: { "redis.host": "redis" } }).check();
    expect(res.status).toBe("degraded");
    expect(res.services.redis).toBe("error");
  });

  it("is ok when the Redis that was set up answers", async () => {
    const res = await controller({ env: { "redis.host": "redis" } }).check();
    expect(res.status).toBe("ok");
    expect(res.services.redis).toBe("ok");
  });

  it("recognises keys saved in the admin settings without revealing them", async () => {
    const res = await controller({
      saved: {
        stripe_secret_key: "sk_live_secret", resend_api_key: "re_secret",
        s3_access_key_id: "id_secret", s3_secret_access_key: "s3_secret",
      },
    }).check();
    expect(res.services).toMatchObject({ stripe: "configured", s3: "configured", email: "configured" });
    expect(JSON.stringify(res)).not.toContain("secret");
  });

  it("recognises keys from the server's environment", async () => {
    const res = await controller({
      env: {
        "stripe.secretKey": "sk_live_1234567890", "email.apiKey": "re_1",
        "s3.accessKeyId": "id", "s3.secretAccessKey": "key",
      },
    }).check();
    expect(res.services).toMatchObject({ stripe: "configured", s3: "configured", email: "configured" });
  });

  it("reports missing and half-entered keys as not configured", async () => {
    const res = await controller({ saved: { s3_access_key_id: "id" } }).check();
    expect(res.status).toBe("ok");
    expect(res.services).toMatchObject({ stripe: "not_configured", s3: "not_configured", email: "not_configured" });
  });

  it("still answers when the database is down", async () => {
    const res = await controller({ dbDown: true }).check();
    expect(res.status).toBe("degraded");
    expect(res.services).toMatchObject({ database: "error", stripe: "unknown", s3: "unknown", email: "unknown" });
  });
});
