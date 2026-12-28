import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ConfigError,
  connectCmssy,
  describeError,
  isOutcomeUnknown,
  readConfig,
} from "../src/index.mjs";
import { ACCOUNT, TOKEN, WORKSPACE } from "./world.mjs";

const env = (patch) => ({
  CMSSY_API_URL: "https://api.example.test/graphql",
  CMSSY_TOKEN: TOKEN,
  CMSSY_ACCOUNT_ID: ACCOUNT,
  ...patch,
});

test("reads the workspace from the token and keeps the address as given", () => {
  const config = readConfig(env());
  assert.deepEqual(
    { ...config, scope: config.scope.length },
    {
      apiUrl: "https://api.example.test/graphql",
      token: TOKEN,
      accountId: ACCOUNT,
      workspaceId: WORKSPACE,
      integrationId: "c".repeat(24),
      scope: 64,
    },
  );
});

test("accepts plain http only on a loopback host", () => {
  for (const url of [
    "http://localhost:4000/graphql",
    "http://127.0.0.1:4000/graphql",
    "http://[::1]:4000/graphql",
  ])
    assert.equal(readConfig(env({ CMSSY_API_URL: url })).apiUrl, url);
});

test("refuses every address that could leak the token", () => {
  const refused = {
    undefined: undefined,
    empty: "",
    "no default host": "/graphql",
    "http on a public host": "http://api.example.test/graphql",
    "http on a lookalike": "http://localhost.example.test/graphql",
    credentials: "https://user:pass@api.example.test/graphql",
    "empty credentials": "https://@api.example.test/graphql",
    query: "https://api.example.test/graphql?x=1",
    "empty query": "https://api.example.test/graphql?",
    fragment: "https://api.example.test/graphql#x",
    "base address": "https://api.example.test",
    delivery: "https://api.example.test/public/org/workspace/graphql",
    "other path": "https://api.example.test/graphql/extra",
    "padded": " https://api.example.test/graphql",
    "other scheme": "ftp://api.example.test/graphql",
  };
  for (const [name, url] of Object.entries(refused))
    assert.throws(
      () => readConfig(env({ CMSSY_API_URL: url })),
      ConfigError,
      `The address "${name}" was accepted, so the integration key would be sent to it.`,
    );
});

test("refuses a missing or malformed token and account without echoing them", () => {
  const secret = "ci_not-a-real-key-but-still-secret";
  for (const patch of [
    { CMSSY_TOKEN: undefined },
    { CMSSY_TOKEN: secret },
    { CMSSY_TOKEN: TOKEN + "x" },
    { CMSSY_ACCOUNT_ID: undefined },
    { CMSSY_ACCOUNT_ID: "B".repeat(24) },
    { CMSSY_ACCOUNT_ID: "b".repeat(23) },
  ])
    assert.throws(
      () => readConfig(env(patch)),
      (error) => error instanceof ConfigError && !error.message.includes(secret),
    );
});

test("separates the state of two accounts, workspaces and addresses", () => {
  const other = `ci_${"d".repeat(24)}_${"c".repeat(24)}_${"s".repeat(43)}`;
  const scopes = [
    readConfig(env()),
    readConfig(env({ CMSSY_ACCOUNT_ID: "e".repeat(24) })),
    readConfig(env({ CMSSY_TOKEN: other })),
    readConfig(env({ CMSSY_API_URL: "http://localhost:4000/graphql" })),
  ].map((config) => config.scope);
  assert.equal(new Set(scopes).size, 4);
});

test("only a named refusal is a known outcome", () => {
  const known = { code: "CONFLICT" };
  assert.equal(isOutcomeUnknown(known), false);
  for (const error of [
    new Error("socket hang up"),
    Object.assign(new Error("reset"), { code: "ECONNRESET" }),
    { code: "TIMEOUT" },
    { code: "INTERNAL_SERVER_ERROR" },
    { code: "CONFLICT", status: 502 },
    null,
  ])
    assert.equal(
      isOutcomeUnknown(error),
      true,
      `${JSON.stringify(error)} read as a refusal, so a write that may have happened would be repeated or dropped.`,
    );
});

test("removes every secret from an error text", () => {
  const error = Object.assign(new Error(`401 for Bearer ${TOKEN} at ${TOKEN}`), {
    code: "UNAUTHENTICATED",
  });
  assert.equal(
    describeError(error, [TOKEN, undefined, ""]),
    "UNAUTHENTICATED 401 for Bearer [redacted] at [redacted]",
  );
});

test("hands the SDK the address, the token and a fetch that refuses redirects", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (address, init) => {
    seen.push({ address, init });
    return new Response("{}");
  });
  const listings = Object.fromEntries(
    [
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
    ].map((name) => [name, () => {}]),
  );
  let options;
  const api = await connectCmssy(readConfig(env()), async () => ({
    createCommerceApi: (given) => ((options = given), { listings }),
  }));
  assert.equal(api.listings, listings);
  assert.deepEqual(
    { apiUrl: options.apiUrl, token: options.token },
    { apiUrl: "https://api.example.test/graphql", token: TOKEN },
  );
  await options.fetch("https://api.example.test/graphql", { method: "POST" });
  assert.deepEqual(seen, [
    {
      address: "https://api.example.test/graphql",
      init: { method: "POST", redirect: "error" },
    },
  ]);
});

test("names what an SDK without the listings API lacks", async () => {
  const config = readConfig(env());
  await assert.rejects(
    connectCmssy(config, async () => ({
      createCommerceApi: () => ({ listings: { openCommands() {} } }),
    })),
    /lacks listings\.effectiveCapabilities, .*listings\.submitImportPage$/,
  );
  await assert.rejects(
    connectCmssy(config, () => Promise.reject(new Error("ERR_MODULE_NOT_FOUND"))),
    /pinned build in README/,
  );
});
