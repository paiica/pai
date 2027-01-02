import { SiteSettingsService } from "./site-settings.service";

// A key-value table in memory, enough for getPublic().
function serviceWith(rows: Record<string, string>) {
  const prisma = {
    siteSetting: {
      findMany: async ({ where }: any) =>
        Object.entries(rows).filter(([k]) => where.key.in.includes(k)).map(([key, value]) => ({ key, value })),
    },
  };
  return new SiteSettingsService(prisma as any);
}

describe("SiteSettingsService.getPublic header button", () => {
  const rows = {
    header_button_enabled: "true",
    header_button_href: "/courses",
    header_button_label: "Browse courses",
    header_button_label_fr: "Voir les cours",
    header_button_label_ar: "",
    stripe_secret_key: "never-public",
  };

  it("returns the button's settings and nothing private", async () => {
    await expect(serviceWith(rows).getPublic("en")).resolves.toEqual({
      header_button_enabled: "true", header_button_href: "/courses", header_button_label: "Browse courses",
    });
  });

  it("uses the visitor's language when it has its own text", async () => {
    expect((await serviceWith(rows).getPublic("fr")).header_button_label).toBe("Voir les cours");
  });

  it("keeps the English text when a language is left empty", async () => {
    expect((await serviceWith(rows).getPublic("ar")).header_button_label).toBe("Browse courses");
  });
});
