import { createClient } from "@cmssy/core";
import { api } from "../../src/api.js";

type Address = { base: string; organization: string; workspace: string; workspaceId: string };
type Item = { recordId: string; quantity: number; variantSelections?: Record<string, string> };
type State = {
  reservation: { status: string } | null;
  payment: { allowed: boolean; reason: string | null };
};

export interface Buyer {
  add(item: Item): Promise<unknown>;
  checkout(email: string): Promise<{ id: string; accessToken: string; total: number }>;
  look(orderId: string, accessToken: string): Promise<State & { items: { id: string }[] }>;
}

export function httpBuyer({ base, organization, workspace, workspaceId }: Address, session: string): Buyer {
  const call = api(`${base}/public/${organization}/${workspace}/graphql`, { "x-cart-session": session });
  return {
    add: (item) =>
      call("mutation($input:AddToCartInput!){cart{addItem(input:$input){id}}}", { input: { workspaceId, ...item } }),
    checkout: async (customerEmail) =>
      (
        await call<{ cart: { checkout: { id: string; accessToken: string; total: number } } }>(
          "mutation($input:CheckoutInput!){cart{checkout(input:$input){id accessToken total}}}",
          { input: { workspaceId, customerEmail, acceptsPendingReservation: true } },
        )
      ).cart.checkout,
    look: async (id, token) =>
      (
        await call<{ public: { order: { byToken: State & { items: { id: string }[] } } } }>(
          "query($ws:ID!,$id:ID!,$token:String!){public{order{byToken(workspaceId:$ws,orderId:$id,accessToken:$token){reservation{status} payment{allowed reason} items{id}}}}}",
          { ws: workspaceId, id, token },
        )
      ).public.order.byToken,
  };
}

export function sdkBuyer(address: Address, session: string): Buyer {
  const { commerce } = createClient({
    apiUrl: `${address.base}/graphql`,
    org: address.organization,
    workspaceSlug: address.workspace,
    headers: { "x-cart-session": session },
    retry: false,
  });
  return {
    add: (item) => commerce.cart.addItem(item),
    checkout: async (customerEmail) => {
      const order = await commerce.cart.checkout({ customerEmail, acceptsPendingReservation: true });
      if (!order.accessToken) throw new Error("The checkout gave no token");
      return { ...order, accessToken: order.accessToken };
    },
    look: (orderId, accessToken) => commerce.orders.get({ orderId, accessToken }),
  };
}
