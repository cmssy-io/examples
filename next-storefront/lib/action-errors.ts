"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import { copyFor } from "./shop-copy";

export function isStaleDeployment(error: unknown): boolean {
  return unstable_isUnrecognizedActionError(error);
}

export function reloadIfStaleDeployment(error: unknown): boolean {
  if (!isStaleDeployment(error)) return false;
  window.location.reload();
  return true;
}

export class ActionResultError extends Error {}

export function actionErrorMessage(error: unknown, fallback: string): string {
  if (isStaleDeployment(error))
    return copyFor(document.documentElement.lang).siteUpdated;
  return error instanceof ActionResultError && error.message
    ? error.message
    : fallback;
}
