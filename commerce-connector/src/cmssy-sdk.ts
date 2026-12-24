import { CmssyWebhookError, verifyCmssyWebhook } from "@cmssy/core";
import { createCommerceApi, type SaleDocumentInput, type SaleStockInput } from "@cmssy/core/commerce";
import type { Cmssy } from "./cmssy.js";

export function overSdk(apiUrl: string, token: string, secret: string): Cmssy {
  const cmssy = createCommerceApi({ apiUrl, token });
  return {
    webhook: async (body, signature, now) => {
      try {
        const event = await verifyCmssyWebhook({ body, signatureHeader: signature ?? null, secret, now });
        return event as unknown as { event: string; data: unknown };
      } catch (error) {
        if (error instanceof CmssyWebhookError) return null;
        throw error;
      }
    },
    announce: (input) => cmssy.stockCommands.announce(input),
    report: (input) => cmssy.stockCommands.report(input),
    open: (after) => cmssy.stockCommands.open({ first: 50, after: after ?? undefined }),
    bind: (input) => cmssy.references.bind(input),
    resolve: async (key) => (await cmssy.references.resolve([key]))[0]!,
    stock: (target) => cmssy.stock.get(target),
    sync: (input) => cmssy.stock.sync(input),
    cursor: () => cmssy.changes.cursor(),
    changes: (after) => cmssy.changes.list({ after, first: 100 }),
    orders: async (after) => {
      const { nextCursor, items } = await cmssy.orders.list({ first: 50, after: after ?? undefined });
      return { nextCursor, items: items.map(brief) };
    },
    order: async (id) => {
      const order = await cmssy.orders.get(id);
      return order && brief(order);
    },
    importSale: ({ document, stock }) =>
      cmssy.sales.import({ document: document as SaleDocumentInput, stock: stock as SaleStockInput }),
  };
}

const brief = ({ id, state, paymentStatus, fulfillmentStatus }: { id: string; state: string; paymentStatus: string; fulfillmentStatus: string }) =>
  ({ id, state, paymentStatus, fulfillmentStatus });
