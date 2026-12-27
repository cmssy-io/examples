import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createStore } from "../src/store.js";

test("workspace cursors persist separately across CLI runs", (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), "connector-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = pathToFileURL(dir + "/");
  const key = "org/shop/123/cursor";
  const other = "org%2Fshop/123/cursor";
  const store = createStore(root);
  store.set(key, "42");
  store.set(other, "7");
  const reopened = createStore(root);
  assert.equal(reopened.get(key), "42");
  assert.equal(reopened.get(other), "7");
  assert.equal(fs.readdirSync(dir).length, 2);
});
