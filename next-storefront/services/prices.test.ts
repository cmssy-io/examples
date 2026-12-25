import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop", draftSecret: "x".repeat(16) },
}));
vi.mock("@/lib/cmssy/member-token", () => ({ memberAccessToken: vi.fn() }));
vi.mock("@/services/channel", () => ({ activeChannel: vi.fn() }));
vi.mock("@/lib/cmssy/preview-secret", () => ({ previewSecret: vi.fn() }));

const { memberAccessToken } = await import("@/lib/cmssy/member-token");
const { activeChannel } = await import("@/services/channel");
const { previewSecret } = await import("@/lib/cmssy/preview-secret");
const { loadPriceOverlay, settleOverlay } = await import("./prices");
type Viewer = import("./prices").Viewer;

const viewer = (channelCurrency: string | null): Viewer => ({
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

describe("catalogue and product pricing", () => {
  const signedIn = (secret: string | undefined) => {
    vi.mocked(memberAccessToken).mockResolvedValue("member-token");
    vi.mocked(activeChannel).mockResolvedValue({
      channel: null,
      gone: false,
      probe: null,
    });
    vi.mocked(previewSecret).mockResolvedValue(secret);
  };
  const memberPrices = async () => {
    const sent: { variables: Record<string, unknown>; headers: Headers }[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
      const { query, variables } = JSON.parse(String(init.body));
      if (query.includes("siteConfig")) {
        return Response.json({
          data: {
            public: {
              siteConfig: { workspaceId: "w1", defaultLanguage: "en" },
            },
          },
        });
      }
      sent.push({ variables, headers: new Headers(init.headers) });
      return Response.json({ data: { account: { prices: [] } } });
    });
    await loadPriceOverlay([{ recordId: "p1" }]);
    return sent[0];
  };

  it("sends the draft secret with the member's product prices", async () => {
    signedIn("draft-secret");

    const request = await memberPrices();

    expect(request.variables.previewSecret).toBe("draft-secret");
  });

  it("sends no secret outside draft mode", async () => {
    signedIn(undefined);

    const request = await memberPrices();

    expect(request.variables).toEqual({
      workspaceId: "w1",
      items: [{ recordId: "p1" }],
    });
  });

  it("reads the prices as the member", async () => {
    signedIn(undefined);

    const request = await memberPrices();

    expect(request.headers.get("authorization")).toBe("Bearer member-token");
  });
});

describe("prices on a channel, more items than one request takes", () => {
  interface PriceVariables {
    items: { recordId: string }[];
    channel?: string;
    locale?: string;
    previewSecret?: string;
  }
  const onChannel = (
    accessToken: string | undefined,
    secret: string | undefined,
  ) => {
    vi.mocked(memberAccessToken).mockResolvedValue(accessToken);
    vi.mocked(activeChannel).mockResolvedValue({
      channel: {
        key: "b2b",
        name: "Trade",
        priceAccess: "PUBLIC",
        displayMode: "net",
      },
      gone: false,
      probe: null,
    });
    vi.mocked(previewSecret).mockResolvedValue(secret);
  };
  const records = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      recordId: `p${index + 1}`,
    }));
  const wire = () => {
    const sent: PriceVariables[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
      const { query, variables } = JSON.parse(String(init.body));
      if (query.includes("siteConfig")) {
        return Response.json({
          data: {
            public: {
              siteConfig: { workspaceId: "w1", defaultLanguage: "en" },
            },
          },
        });
      }
      sent.push(variables);
      return Response.json({
        data: {
          account: { prices: [] },
          public: {
            pricing: {
              prices: {
                currency: null,
                displayMode: "net",
                priceWithheld: null,
                nextChangeAt: null,
                items: [],
              },
            },
          },
        },
      });
    });
    return sent;
  };
  const sizes = (sent: PriceVariables[]) =>
    sent.map(({ items }) => items.length).sort((a, b) => b - a);
  const priced = (sent: PriceVariables[]) =>
    sent.flatMap(({ items }) => items.map((item) => item.recordId)).sort();
  const ids = (count: number) =>
    records(count)
      .map((item) => item.recordId)
      .sort();

  it("reads a member's prices on the channel, a hundred items a request", async () => {
    onChannel("member-token", undefined);
    const sent = wire();

    await loadPriceOverlay(records(101));

    expect(sent.map((request) => request.channel)).toEqual(["b2b", "b2b"]);
    expect(sizes(sent)).toEqual([100, 1]);
    expect(priced(sent)).toEqual(ids(101));
  });

  it("reads a guest's prices on the channel with the draft secret and the locale, fifty items a request", async () => {
    onChannel(undefined, "draft-secret");
    const sent = wire();

    await loadPriceOverlay(records(51), "pl");

    expect(sent.map((request) => request.channel)).toEqual(["b2b", "b2b"]);
    expect(sent.map((request) => request.locale)).toEqual(["pl", "pl"]);
    expect(sent.map((request) => request.previewSecret)).toEqual([
      "draft-secret",
      "draft-secret",
    ]);
    expect(sizes(sent)).toEqual([50, 1]);
    expect(priced(sent)).toEqual(ids(51));
  });
});
