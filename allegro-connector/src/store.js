import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
export function createStore(root) {
  const dir = fileURLToPath(root);
  const file = (k) => join(dir, encodeURIComponent(k) + ".json");
  return {
    keys(prefix) {
      return fs
        .readdirSync(dir)
        .filter(
          (name) =>
            name.startsWith(encodeURIComponent(prefix)) &&
            name.endsWith(".json"),
        )
        .map((name) => decodeURIComponent(name.slice(0, -5)));
    },
    get(k) {
      if (fs.existsSync(file(k)))
        return JSON.parse(fs.readFileSync(file(k), "utf8"));
    },
    set(k, v) {
      const tmp = file(randomUUID());
      fs.writeFileSync(tmp, JSON.stringify(v), { flag: "wx", mode: 0o600 });
      fs.renameSync(tmp, file(k));
    },
  };
}
