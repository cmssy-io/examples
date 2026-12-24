import type { Api } from "./api.js";
import { ANNOUNCE, BIND, CHANGES, CURSOR, IMPORT_SALE, OPEN, ORDER, ORDERS, REPORT, RESOLVE, STOCK, SYNC } from "./operations.js";
import { verify } from "./signature.js";

export type Key = { externalType: string; externalId: string };
export type Target = { recordId: string; variantId?: string };
export type ReferenceTarget = { kind: "PRODUCT" | "VARIANT"; id: string; variantId?: string };
export type Report = { orderId: string; poolId: string; key: string; result: "SUCCEEDED" | "REJECTED" };
export type Order = { id: string; state: string; paymentStatus: string; fulfillmentStatus: string };
export type Change = { id: string; type: string; action: string; objectId: string; version: number };
export type OpenCommands = {
  orderId: string;
  poolId: string;
  qualification: boolean;
  commands: {
    key: string;
    action: string;
    status: string;
    attemptId: string;
    epoch: number;
    expiresAt: string | null;
    lines: { itemId: string; quantity: number }[];
  }[];
};
export type Sale = { document: object; stock: object };
type Page<T> = { nextCursor: string | null; items: T[] };

// All that a connector asks of cmssy. `overHttp` below does it with plain
// GraphQL, `overSdk` in cmssy-sdk.ts with the @cmssy/core package. Both pass the
// same acceptance test, so take the one that fits your system.
export interface Cmssy {
  // The event of a genuine webhook, or null when the signature is wrong.
  webhook(body: string, signature: string | undefined, now: number): Promise<{ event: string; data: unknown } | null>;
  announce(input: { version: string; contract: number }): Promise<unknown>;
  report(input: Report): Promise<unknown>;
  open(after: string | null): Promise<Page<OpenCommands>>;
  bind(input: { key: Key; target: ReferenceTarget }): Promise<unknown>;
  resolve(key: Key): Promise<{ status: string; target: { id: string } | null }>;
  stock(target: Target): Promise<{ owner: string; epoch: number; available: number | null }>;
  sync(input: { target: Target; available: number; sourceVersion: string; asOf: string; epoch: number }): Promise<unknown>;
  cursor(): Promise<string | null>;
  changes(after: string): Promise<{ nextCursor: string; hasMore: boolean; items: Change[] }>;
  orders(after: string | null): Promise<Page<Order>>;
  order(id: string): Promise<Order | null>;
  importSale(input: Sale): Promise<{ orderId: string | null; status: string }>;
}

export function overHttp(api: Api, secret: string): Cmssy {
  return {
    webhook: async (body, signature, now) =>
      verify(secret, body, signature, now) ? (JSON.parse(body) as { event: string; data: unknown }) : null,
    announce: (input) => api(ANNOUNCE, input),
    report: (input) => api(REPORT, { input }),
    open: async (after) =>
      (await api<{ order: { openExternalOperations: Page<OpenCommands> } }>(OPEN, { after })).order.openExternalOperations,
    bind: (input) => api(BIND, input),
    resolve: async (key) =>
      (await api<{ reference: { resolve: { status: string; target: { id: string } | null } } }>(RESOLVE, { key })).reference.resolve,
    stock: async (target) =>
      (await api<{ inventory: { get: { owner: string; epoch: number; available: number | null } } }>(STOCK, { target })).inventory.get,
    sync: (input) => api(SYNC, input),
    cursor: async () => (await api<{ changes: { cursor: string | null } }>(CURSOR)).changes.cursor,
    changes: async (after) =>
      (await api<{ changes: { list: { nextCursor: string; hasMore: boolean; items: Change[] } } }>(CHANGES, { after })).changes.list,
    orders: async (after) => (await api<{ order: { list: Page<Order> } }>(ORDERS, { after })).order.list,
    order: async (id) => (await api<{ order: { get: Order | null } }>(ORDER, { id })).order.get,
    importSale: async (sale) =>
      (await api<{ salesImport: { import: { orderId: string | null; status: string } } }>(IMPORT_SALE, sale)).salesImport.import,
  };
}
