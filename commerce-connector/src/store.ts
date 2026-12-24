import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

// A file stands in for the database of your system. What matters is the rule:
// the state and the answer to a command are saved together, before replying.
export function store<T>(path: string, initial: T) {
  let value: T = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : initial;
  return {
    read: () => value,
    write: (change: (draft: T) => void) => {
      const draft = structuredClone(value);
      change(draft);
      writeFileSync(`${path}.tmp`, JSON.stringify(draft, null, 2), { mode: 0o600 });
      renameSync(`${path}.tmp`, path);
      value = draft;
    },
  };
}
