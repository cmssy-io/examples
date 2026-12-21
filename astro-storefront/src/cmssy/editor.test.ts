import { expect, it, vi } from "vitest";
import { siteHeaderBlock } from "./blocks";
import { loadLayoutBlocks } from "./editor";

vi.mock("astro:actions", () => ({ actions: {} }));
vi.mock("./load-mega", () => ({
  loadMegaMenu: vi.fn().mockRejectedValue(new Error("catalog unavailable")),
}));

it("keeps the header usable when the menu fails", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(await siteHeaderBlock.loader?.({ content: {} })).toEqual({ categories: [] });
  } finally {
    warn.mockRestore();
  }
});

it("preserves raw category patches without changing the registered schema", async () => {
  const { blocks } = await loadLayoutBlocks();
  const header = blocks.find((block) => block.type === "site-header");
  expect(header?.props).toHaveProperty("brandName");
  expect(header?.props).not.toHaveProperty("navCategories");
  expect(siteHeaderBlock.props).toHaveProperty("navCategories");
});
