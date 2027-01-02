import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { addItemAction, findBySkuAction } from "@/lib/actions/cart";
import { LocaleProvider } from "./locale-ui";
import { useAddBySku } from "./use-add-by-sku";

vi.mock("next/navigation", () => ({ usePathname: () => "/quick-order" }));
vi.mock("@/lib/actions/cart", () => ({
  findBySkuAction: vi.fn(),
  addItemAction: vi.fn().mockResolvedValue({ error: "Unexpected cart write" }),
}));
vi.mock("./cart-provider", () => ({ useCart: () => ({ preview: false }) }));
vi.mock("./cart-ui", () => ({ useCartUi: () => ({}) }));

it.each([
  { available: 0, variants: [] },
  {
    available: 5,
    variants: [
      { inventory: 0, selectedOptions: [{ name: "size", value: "S" }] },
    ],
  },
])(
  "rejects sold-out parent or selected SKU before adding (aggregate $available)",
  async ({ available, variants }) => {
    vi.mocked(findBySkuAction).mockResolvedValueOnce({
      matches: [
        {
          id: "p1",
          data: { title: "Case" },
          available,
          variantCount: 2,
          variants,
        },
      ],
    });
    const capture = vi.fn<(add: ReturnType<typeof useAddBySku>) => void>();
    function Probe() {
      capture(useAddBySku());
      return null;
    }
    renderToStaticMarkup(
      <LocaleProvider
        value={{ locale: "en", defaultLocale: "en", locales: ["en"] }}
      >
        <Probe />
      </LocaleProvider>,
    );
    const [add] = capture.mock.calls[0];
    const result = await add([{ sku: "CASE", quantity: 1 }]);
    expect(result).toMatchObject([{ ok: false, reason: "Out of stock" }]);
    expect(addItemAction).not.toHaveBeenCalled();
  },
);
