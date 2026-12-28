import fs from "node:fs";
import { join } from "node:path";

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// Serialize stale-PID replacement, including the instant the lock file is empty.
function acquire(lock) {
  const guard = lock + ".guard";
  try {
    fs.mkdirSync(guard, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error("Journal acquisition in progress. Inspect journal.lock.guard before recovery.");
  }
  try {
    acquireExclusive(lock);
  } finally {
    fs.rmdirSync(guard);
  }
}

function acquireExclusive(lock) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
      return;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const owner = Number(fs.readFileSync(lock, "utf8"));
      if (Number.isInteger(owner) && owner > 0 && alive(owner))
        throw new Error("Another run holds the journal of this account");
      fs.rmSync(lock, { force: true });
    }
  }
  throw new Error("Cannot acquire the journal lock");
}

function syncDir(dir) {
  const fd = fs.openSync(dir, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function load(file, scope, repair) {
  const entries = new Map();
  if (!fs.existsSync(file)) return { entries, empty: true };
  const text = fs.readFileSync(file, "utf8");
  const end = text.lastIndexOf("\n") + 1;
  if (end < text.length && repair) fs.truncateSync(file, Buffer.byteLength(text.slice(0, end)));
  const lines = text.slice(0, end).split("\n").slice(0, -1);
  lines.forEach((line, index) => {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw new Error("The journal is corrupt at line " + (index + 1));
    }
    if (index === 0) {
      if (row.scope !== scope)
        throw new Error("The journal belongs to another workspace or account");
    } else entries.set(row.key, row.entry);
  });
  return { entries, empty: lines.length === 0 };
}

export function openJournal({ dir, scope, readOnly = false }) {
  const file = join(dir, "journal.jsonl");
  const lock = join(dir, "journal.lock");
  if (readOnly) {
    const { entries } = load(file, scope, false);
    return {
      get: (key) => entries.get(key),
      entries: () => [...entries],
      put() {
        throw new Error("The journal is open read-only");
      },
      close() {},
    };
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  acquire(lock);
  let fd;
  try {
    const { entries, empty } = load(file, scope, true);
    fd = fs.openSync(file, "a", 0o600);
    const append = (row) => {
      fs.writeFileSync(fd, JSON.stringify(row) + "\n");
      fs.fsyncSync(fd);
    };
    if (empty) {
      append({ scope });
      syncDir(dir);
    }
    return {
      get: (key) => entries.get(key),
      entries: () => [...entries],
      put(key, entry) {
        append({ key, entry });
        entries.set(key, entry);
        return entry;
      },
      close() {
        fs.closeSync(fd);
        fs.rmSync(lock, { force: true });
      },
    };
  } catch (error) {
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
    throw error;
  }
}
