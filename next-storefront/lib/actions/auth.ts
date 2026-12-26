"use server";

import { customerMessage } from "@/lib/cmssy/api-refusal";
import { actionCopy } from "@/lib/locale";
import * as authService from "@/services/auth";
import { toSessionPayload } from "@/lib/cmssy/access-claims";
import { clearCartToken } from "@/lib/cmssy/cart-cookie";
import {
  clearSession,
  readSession,
  writeSession,
  type SessionUser,
} from "@/lib/cmssy/session";

export interface AuthActionResult {
  ok: boolean;
  message?: string;
  user?: SessionUser;
}

export async function signInAction(
  identity: string,
  password: string,
): Promise<AuthActionResult> {
  try {
    const result = await authService.signIn(String(identity), String(password));
    const payload = toSessionPayload(result);
    if (!payload) {
      return {
        ok: false,
        message: result.message || (await actionCopy()).signInFailed,
      };
    }
    await writeSession(payload);
    return { ok: true, user: payload.user };
  } catch (error) {
    const copy = await actionCopy();
    return {
      ok: false,
      message: customerMessage(error, copy, copy.signInFailed),
    };
  }
}

export async function registerAction(
  identity: string,
  password: string,
  fields: Record<string, unknown>,
): Promise<AuthActionResult> {
  try {
    const result = await authService.register(
      String(identity),
      String(password),
      fields,
    );
    return { ok: result.success, message: result.message };
  } catch (error) {
    const copy = await actionCopy();
    return {
      ok: false,
      message: customerMessage(error, copy, copy.registrationFailed),
    };
  }
}

export async function signOutAction(): Promise<{ ok: true }> {
  const session = await readSession();
  if (session) {
    await authService.signOut(session.refreshToken).catch(() => undefined);
  }
  await clearSession();
  await clearCartToken();
  return { ok: true };
}
