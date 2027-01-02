import { CurrencyService } from "./currency.service";

const USD = { code: "USD", symbol: "$", is_active: true, is_default: true, fx_rate: 1 };
const CAD = { code: "CAD", symbol: "CA $", is_active: true, is_default: false, fx_rate: 1.4 };

function build() {
  const later = <T>(value: () => T) => new Promise<T>((resolve) => setTimeout(() => resolve(value()), 5));
  const rows: Record<string, any> = { USD: { ...USD }, CAD: { ...CAD } };
  const prisma = {
    currency: {
      findFirst: jest.fn(() => later(() => rows.USD)),
      findUnique: jest.fn(({ where }: any) => later(() => rows[where.code] ?? null)),
    },
  };
  return { rows, prisma, service: new CurrencyService(prisma as any, {} as any) };
}

describe("CurrencyService.resolvePrice", () => {
  it("looks a currency up once for a whole list", async () => {
    const { prisma, service } = build();
    const prices = await Promise.all(Array.from({ length: 20 }, (_, i) => service.resolvePrice(i + 1, null, {}, "CAD")));
    expect(prisma.currency.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.currency.findUnique).toHaveBeenCalledTimes(1);
    expect(prices[0]).toEqual({ currency_code: "CAD", symbol: "CA $", price: 1.4, compare_at_price: null, is_converted: true });
    expect(prices[19].price).toBe(28);
  });

  it("keeps each row's own price for the currency", async () => {
    const { service } = build();
    const [own, converted] = await Promise.all([
      service.resolvePrice(549.64, null, { CAD: { price: 795 } }, "CAD"),
      service.resolvePrice(100, 200, {}, "cad"),
    ]);
    expect(own).toMatchObject({ price: 795, is_converted: false });
    expect(converted).toMatchObject({ price: 140, compare_at_price: 280, is_converted: true });
  });

  it("does not mix up different currencies asked for together", async () => {
    const { service } = build();
    const [cad, usd, unknown] = await Promise.all([
      service.resolvePrice(10, null, {}, "CAD"),
      service.resolvePrice(10, null, {}, "USD"),
      service.resolvePrice(10, null, {}, "XXX"),
    ]);
    expect([cad.currency_code, usd.currency_code, unknown.currency_code]).toEqual(["CAD", "USD", "USD"]);
  });

  it("uses a changed rate on the next request", async () => {
    const { rows, service } = build();
    await service.resolvePrice(10, null, {}, "CAD");
    rows.CAD = { ...CAD, fx_rate: 2 };
    expect((await service.resolvePrice(10, null, {}, "CAD")).price).toBe(20);
  });

  it("tries again after a failed lookup", async () => {
    const { prisma, service } = build();
    prisma.currency.findFirst.mockRejectedValueOnce(new Error("no connection"));
    const failed = await Promise.allSettled([service.resolvePrice(10, null, {}, "CAD"), service.resolvePrice(10, null, {}, "CAD")]);
    expect(failed.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect((await service.resolvePrice(10, null, {}, "CAD")).price).toBe(14);
  });
});
