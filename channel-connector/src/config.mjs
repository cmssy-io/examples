import { createHash } from "node:crypto";

export class ConfigError extends Error {
  name = "ConfigError";
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const TOKEN = /^ci_([a-f0-9]{24})_([a-f0-9]{24})_[A-Za-z0-9_-]{43}$/;
const ID = /^[a-f0-9]{24}$/;
const REFUSALS = new Set([
  "FORBIDDEN",
  "UNAUTHENTICATED",
  "NOT_FOUND",
  "CONFLICT",
  "INVALID_INPUT",
  "BAD_USER_INPUT",
  "GRAPHQL_VALIDATION_FAILED",
  "STALE_REVISION",
  "STALE_ASSIGNMENT",
  "UNSUPPORTED_VERSION",
  "UNSUPPORTED_CAPABILITY",
  "UNAVAILABLE",
  "IDEMPOTENCY_CONFLICT",
  "RATE_LIMITED",
]);

function need(condition, message) {
  if (!condition) throw new ConfigError(message);
}

export const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

export const scopeOf = (apiUrl, workspaceId, accountId) =>
  digest([apiUrl, workspaceId, accountId]);

function readApiUrl(raw) {
  need(
    typeof raw === "string" && raw !== "" && raw === raw.trim(),
    "Set CMSSY_API_URL to the full GraphQL address",
  );
  need(!/[?#]/.test(raw), "CMSSY_API_URL must not carry a query or fragment");
  const url = URL.canParse(raw) ? new URL(raw) : null;
  need(url, "CMSSY_API_URL is not a URL");
  need(
    !url.username && !url.password && !raw.includes("@"),
    "CMSSY_API_URL must not carry credentials",
  );
  need(
    url.protocol === "https:" ||
      (url.protocol === "http:" && LOOPBACK.has(url.hostname)),
    "CMSSY_API_URL must use https, or http on a loopback host",
  );
  need(
    url.pathname.endsWith("/graphql") && !url.pathname.includes("/public/"),
    "CMSSY_API_URL must end in /graphql",
  );
  return url.href;
}

export function readConfig(env) {
  const apiUrl = readApiUrl(env.CMSSY_API_URL);
  const parts = TOKEN.exec(env.CMSSY_TOKEN ?? "");
  need(parts, "Set CMSSY_TOKEN to an integration key (ci_)");
  const accountId = env.CMSSY_ACCOUNT_ID;
  need(
    typeof accountId === "string" && ID.test(accountId),
    "Set CMSSY_ACCOUNT_ID to the 24-character account ID",
  );
  const [token, workspaceId, integrationId] = parts;
  return {
    apiUrl,
    token,
    accountId,
    workspaceId,
    integrationId,
    scope: scopeOf(apiUrl, workspaceId, accountId),
  };
}

export function isOutcomeUnknown(error) {
  return !REFUSALS.has(error?.code) || (error.status ?? 0) >= 500;
}

export function describeError(error, secrets = []) {
  const code = typeof error?.code === "string" ? error.code + " " : "";
  const message = error instanceof Error ? error.message : String(error);
  return secrets
    .filter((secret) => typeof secret === "string" && secret !== "")
    .reduce((text, secret) => text.replaceAll(secret, "[redacted]"), code + message);
}

const OPERATIONS = [
  "effectiveCapabilities",
  "announceCapabilities",
  "schemaRequests",
  "reportCategories",
  "reportSchema",
  "openCommands",
  "command",
  "claimCommand",
  "reportCommand",
  "observeStock",
  "submitImportPage",
];

export async function connectCmssy(
  config,
  load = () => import("@cmssy/core/commerce"),
) {
  const sdk = await load().catch(() => null);
  need(
    typeof sdk?.createCommerceApi === "function",
    "Install the SDK first using the pinned build in README.md",
  );
  const api = sdk.createCommerceApi({
    apiUrl: config.apiUrl,
    token: config.token,
    fetch: (address, init) => fetch(address, { ...init, redirect: "error" }),
  });
  const missing = OPERATIONS.filter(
    (name) => typeof api.listings?.[name] !== "function",
  );
  need(
    missing.length === 0,
    "This @cmssy/core lacks listings." + missing.join(", listings."),
  );
  return api;
}
