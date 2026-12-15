import { describe, expect, it, vi } from "vitest";

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop", draftSecret: "x".repeat(16) },
}));
vi.mock("@/lib/cmssy/member-token", () => ({ memberAccessToken: vi.fn() }));
vi.mock("@/services/channel", () => ({ activeChannel: vi.fn() }));
vi.mock("@/lib/cmssy/preview-secret", () => ({ previewSecret: vi.fn() }));
vi.mock("@cmssy/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@cmssy/core")>()),
  createCmssyClient: () => ({ resolveWorkspaceId: async () => "w1" }),
  getBuyerPrices: vi.fn(async () => []),
  getPublicCatalogPrices: vi.fn(),
  getBuyerCatalogPrices: vi.fn(async () => ({ items: [], total: 0 })),
}));

const { getBuyerCatalogPrices, getBuyerPrices, getPublicCatalogPrices } =
  await import("@cmssy/core");
const { memberAccessToken } = await import("@/lib/cmssy/member-token");
const { activeChannel } = await import("@/services/channel");
const { previewSecret } = await import("@/lib/cmssy/preview-secret");
const { loadCatalogOverlay, loadPriceOverlay, settleOverlay } = await import(
  "./prices"
);
type Viewer = import("./prices").Viewer;

const viewer = (channelCurrency: string | null): Viewer => ({
  workspaceId: "w1",
  accessToken: undefined,
  channel: "eu-export",
  channelCurrency,
  nextChangeAt: null,
});

const failing = async () => {
  throw new Error("network down");
};

describe("a failed price read (CMS-2143)", () => {
  it("keeps the catalogue price on a channel in the default currency", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await settleOverlay(viewer(null), failing)).toBeNull();
  });

  it("prices nothing on a channel in another currency, never the catalogue's", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const overlay = await settleOverlay(viewer("EUR"), failing);

    expect(overlay).toEqual({
      rows: new Map(),
      withheld: null,
      nextChangeAt: null,
      channelCurrency: "EUR",
    });
  });
});

describe("a signed-in member's prices in draft mode", () => {
  const signedIn = (secret: string | undefined) => {
    vi.mocked(memberAccessToken).mockResolvedValue("member-token");
    vi.mocked(activeChannel).mockResolvedValue({
      channel: null,
      gone: false,
      probe: null,
    });
    vi.mocked(previewSecret).mockResolvedValue(secret);
    vi.mocked(getBuyerPrices).mockClear();
    vi.mocked(getBuyerCatalogPrices).mockClear();
  };
  const sentSecret = (mock: { mock: { calls: unknown[][] } }) =>
    (mock.mock.calls[0]?.[2] as { previewSecret?: string }).previewSecret;

  it("sends the draft secret with the member's product prices", async () => {
    signedIn("draft-secret");
    await loadPriceOverlay([{ recordId: "p1" }]);
    expect(sentSecret(vi.mocked(getBuyerPrices))).toBe("draft-secret");
  });

  it("sends the draft secret with the member's catalogue prices", async () => {
    signedIn("draft-secret");
    await loadCatalogOverlay({});
    expect(sentSecret(vi.mocked(getBuyerCatalogPrices))).toBe("draft-secret");
  });

  it("indexes late prices without launching every page at once", async () => {
    signedIn(undefined);
    const read = vi.mocked(getBuyerCatalogPrices);
    let active = 0;
    let peak = 0;
    const total = 5001;
    const priceAmount = { net: 90, tax: 18, gross: 108 };
    await read.withImplementation(
      async (_config, query) => {
        const offset = query.offset ?? 0;
        peak = Math.max(peak, ++active);
        await Promise.resolve();
        active--;
        return {
          items: [
            {
              recordId: String(offset),
              currency: "EUR",
              price: 90,
              priceMax: null,
              listed: true,
              basePrice: 90,
              source: "catalogue",
              listSource: null,
              minQuantity: 1,
              maxQuantity: 999,
              increment: 1,
              displayMode: "net",
              taxRate: 20,
              taxTreatmentKind: "standard",
              priceAmount,
              priceMaxAmount: null,
              basePriceAmount: priceAmount,
            },
          ],
          total,
          hasMore: offset + 50 < total,
          currency: "EUR",
          displayMode: "net",
          taxTreatment: {
            kind: "standard",
            legalNote: null,
            buyerVatId: null,
            buyerVatCountry: null,
            sellerCountry: null,
            shipToCountry: null,
          },
        };
      },
      async () => {
        const overlay = await loadCatalogOverlay({});
        expect(overlay?.rows.size).toBe(101);
        expect(overlay?.rows.get("5000")?.price).toBe(90);
        expect(peak).toBeLessThanOrEqual(8);
      },
    );
  });

  it("stops reading as soon as the public catalogue withholds prices", async () => {
    vi.mocked(memberAccessToken).mockResolvedValue(undefined);
    vi.mocked(activeChannel).mockResolvedValue({
      channel: {
        key: "workshop",
        name: "Workshop",
        priceAccess: "MEMBERS",
        displayMode: "net",
      },
      gone: false,
      probe: null,
    });
    const read = vi.mocked(getPublicCatalogPrices);
    read.mockResolvedValueOnce({
      items: [],
      priceWithheld: "MEMBERS_ONLY",
      nextChangeAt: null,
      total: 5001,
      hasMore: true,
      currency: "EUR",
      displayMode: "net",
    });
    const overlay = await loadCatalogOverlay({});
    expect(overlay?.withheld).toBe("MEMBERS_ONLY");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("sends no secret outside draft mode", async () => {
    signedIn(undefined);
    await loadPriceOverlay([{ recordId: "p1" }]);
    await loadCatalogOverlay({});
    expect(sentSecret(vi.mocked(getBuyerPrices))).toBeUndefined();
    expect(sentSecret(vi.mocked(getBuyerCatalogPrices))).toBeUndefined();
  });
});
