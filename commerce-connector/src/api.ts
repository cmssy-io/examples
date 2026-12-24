export type Api = <T>(query: string, variables?: Record<string, unknown>) => Promise<T>;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`${code}: ${message}`);
  }
}

// The errors of this file and of the SDK both carry a code.
export const errorCode = (error: unknown) =>
  error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : null;

// NO_ANSWER means that the write may or may not have happened. Repeat it with
// the same idempotency key, or read its result. Never invent a new key.
export const NO_ANSWER = "NO_ANSWER";

export function api(url: string, headers: Record<string, string>, timeoutMs = 15_000): Api {
  return async <T>(query: string, variables: Record<string, unknown> = {}) => {
    let response: Response;
    let body: { data?: T; errors?: { message: string; extensions?: Record<string, unknown> }[] };
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      body = await response.json() as typeof body;
    } catch (error) {
      throw new ApiError(String(error), NO_ANSWER);
    }
    const error = body.errors?.[0];
    if (error || !body.data) {
      const { code = `HTTP_${response.status}`, ...details } = error?.extensions ?? {};
      const wait = Number(response.headers.get("retry-after"));
      throw new ApiError(error?.message ?? response.statusText, String(code), details, wait || null);
    }
    return body.data;
  };
}
