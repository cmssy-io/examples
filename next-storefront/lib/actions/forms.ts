"use server";

import { customerMessage } from "@/lib/cmssy/api-refusal";
import { actionCopy } from "@/lib/locale";
import { submitForm } from "@/services/forms";

export interface FormActionResult {
  ok: boolean;
  message: string | null;
  redirectUrl: string | null;
}

export async function submitFormAction(
  formId: string,
  data: Record<string, unknown>,
  website: string,
): Promise<FormActionResult> {
  try {
    const result = await submitForm(String(formId), data, String(website));
    return {
      ok: result.success,
      message: result.message || null,
      redirectUrl: result.redirectUrl ?? null,
    };
  } catch (error) {
    const copy = await actionCopy();
    return {
      ok: false,
      message: customerMessage(error, copy, copy.accountActionFailed),
      redirectUrl: null,
    };
  }
}
