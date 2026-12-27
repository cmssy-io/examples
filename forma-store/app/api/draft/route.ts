import { createDraftRoute } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";

export const GET = cmssy
  ? createDraftRoute(cmssy)
  : () => new Response(null, { status: 404 });
