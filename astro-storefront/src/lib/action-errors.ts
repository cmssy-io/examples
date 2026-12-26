export class ActionResultError extends Error {}

export function actionErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ActionResultError && error.message
    ? error.message
    : fallback;
}
