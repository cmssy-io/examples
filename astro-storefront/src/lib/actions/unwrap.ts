import { isInputError, type ActionError } from "astro:actions";
import { ActionResultError } from "../action-errors";

type ActionOutcome<T> =
  | { data: T; error: undefined }
  | { data: undefined; error: ActionError };

function describe(error: ActionError): string {
  if (!isInputError(error)) return error.message;
  return Object.entries(error.fields)
    .map(([field, messages]) => `${field}: ${(messages ?? []).join(", ")}`)
    .join("; ");
}

export function unwrap<T>(outcome: ActionOutcome<T>): T {
  if (outcome.error) {
    if (outcome.error.code !== "BAD_REQUEST" && !isInputError(outcome.error)) {
      throw outcome.error;
    }
    throw new ActionResultError(describe(outcome.error));
  }
  return outcome.data;
}
