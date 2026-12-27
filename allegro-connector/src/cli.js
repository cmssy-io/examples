import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import fs from "node:fs";
import { createStore } from "./store.js";
import { seller, cmssy } from "./api.js";
import { connect } from "./connector.js";

process.umask(0o077);
const root = new URL("../.state/", import.meta.url);
fs.mkdirSync(root, { recursive: true, mode: 0o700 });
const store = createStore(root);
async function run() {
  const [cmd, id, line] = process.argv.slice(2);
  if (!cmd || cmd === "help")
    return "login | whoami | list | check ID | import ID | events | sync | watch | refunds ID | returns ID | stock ID LINE | publish ID LINE";
  const { api, login } = seller(process.env, store);
  if (cmd === "login") await login();
  if (["login", "whoami"].includes(cmd))
    return { sellerId: (await api("/me")).id };
  if (cmd === "list") {
    const sellerId = (await api("/me")).id;
    const orders = (
      await api("/order/checkout-forms?limit=20")
    ).checkoutForms.map((f) => ({ id: f.id, status: f.status }));
    return { sellerId, orders };
  }
  if (
    ["import", "sync", "watch", "events", "publish"].includes(cmd) &&
    process.env.CMSSY_ALLOW_WRITES !== "on"
  )
    throw Error("Set CMSSY_ALLOW_WRITES=on only in a dedicated test workspace");
  const cms = cmssy(process.env.CMSSY_TOKEN, process.env);
  const file = process.env.CMSSY_STOCK_LINKS_FILE;
  if (file && process.env.CMSSY_STOCK_LINKS)
    throw Error("Choose one stock mapping source");
  const app = await connect(api, cms, store, {
    ...process.env,
    CMSSY_STOCK_LINKS: file
      ? fs.readFileSync(file, "utf8")
      : process.env.CMSSY_STOCK_LINKS,
    CMSSY_REPORT_TARGET: cms.integrationId,
    CMSSY_WORKSPACE: "hosted/" + process.env.CMSSY_WORKSPACE_ID,
  });
  switch (cmd) {
    case "check":
    case "import":
      return app.order(id, cmd === "import");
    case "sync": {
      const page = await app.sync();
      return page.read ||
        page.reportFailed ||
        page.refundChanges ||
        page.inventory
        ? page
        : null;
    }
    case "watch": {
      const stop = new AbortController();
      const shutdown = () => stop.abort();
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
      let backoff = 0;
      while (!stop.signal.aborted) {
        try {
          const page = await app.sync();
          if (
            page.read ||
            backoff ||
            page.reportFailed ||
            page.refundChanges ||
            page.inventory
          )
            console.log(JSON.stringify(page));
          backoff = 0;
          if (page.read === 100) continue;
        } catch (error) {
          backoff = Math.min(backoff ? backoff * 2 : 30000, 300000);
          console.error(error.message);
        }
        try {
          await delay(backoff || 15000, undefined, { signal: stop.signal });
        } catch (e) {
          if (!stop.signal.aborted) throw e;
        }
      }
      return { stopped: true };
    }
    case "events":
      return app.events();
    case "returns":
      return app.returns(id);
    case "refunds":
      return app.refunds(id);
    case "stock":
    case "publish":
      return app.stock(id, line, cmd === "publish");
    default:
      throw Error("Unknown command");
  }
}
const lock = new URL("lock", root);
try {
  if (process.platform === "darwin") {
    try {
      execFileSync(
        "/usr/bin/shlock",
        ["-p", String(process.pid), "-f", fileURLToPath(lock)],
        { stdio: "ignore" },
      );
    } catch {
      throw Error(
        "Cannot acquire .state/lock. Check active jobs and permissions.",
      );
    }
  } else fs.mkdirSync(lock);
  try {
    const result = await run();
    if (result) console.log(JSON.stringify(result));
  } finally {
    if (process.platform === "darwin") fs.unlinkSync(lock);
    else fs.rmdirSync(lock);
  }
} catch (e) {
  console.error(
    e.code === "EEXIST" ? "Another run or stale .state/lock" : e.message,
  );
  process.exitCode = 1;
}
