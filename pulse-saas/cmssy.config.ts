import { defineCmssyConfig } from "@cmssy/next";
const org = process.env.CMSSY_ORG_SLUG;
const workspaceSlug = process.env.CMSSY_WORKSPACE_SLUG;
const draftSecret = process.env.CMSSY_DRAFT_SECRET;
export const cmssy =
  org || workspaceSlug || draftSecret
    ? defineCmssyConfig({ org, workspaceSlug, draftSecret })
    : null;
