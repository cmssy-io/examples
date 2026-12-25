import type { PublicOrder } from "../graphql/types";
import { PublicOrderDocument } from "../graphql/generated/graphql";
import { apiRefusal } from "../lib/cmssy/api-refusal";
import { retryMode } from "../lib/cmssy/retry-mode";
import { visitorHeaders } from "../lib/cmssy/visitor-headers";
import { client } from "./gateway";

export async function fetchOrderByToken(
  orderId: string,
  accessToken: string,
  visitorAddress: string | null,
): Promise<PublicOrder | null> {
  try {
    const data = await client.graphql.query(
      PublicOrderDocument,
      { orderId, accessToken },
      { headers: visitorHeaders(visitorAddress), retry: retryMode() },
    );
    return data.public.order.byToken;
  } catch (error) {
    if (apiRefusal(error)?.code === "NOT_FOUND") return null;
    throw error;
  }
}
