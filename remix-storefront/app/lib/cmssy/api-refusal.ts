import { CmssyGraphqlError, isCmssyError } from "@cmssy/core";

export function apiRefusal(error: unknown): CmssyGraphqlError | null {
  const cause = isCmssyError(error) ? error.cause : error;
  return cause instanceof CmssyGraphqlError ? cause : null;
}
