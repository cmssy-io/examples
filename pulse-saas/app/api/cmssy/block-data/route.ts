import { createCmssyBlockDataRoute } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";
import { blocks } from "@/cmssy/blocks";

export const POST = cmssy
  ? createCmssyBlockDataRoute(cmssy, blocks)
  : () => new Response(null, { status: 404 });
