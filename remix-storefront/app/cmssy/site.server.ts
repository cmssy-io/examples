import { createSite } from "@cmssy/remix";
import { cmssy } from "../../cmssy.config";
import type { Models } from "../graphql/models";
import { retryMode } from "../lib/cmssy/retry-mode";
import { blocks } from "./blocks";

export const site = createSite<Models>({
  ...cmssy,
  blocks,
  retry: retryMode(),
});
