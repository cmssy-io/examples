// Loaded into a LOCAL cmssy backend with `node --import`. It moves the clock by
// the number of milliseconds in CLOCK_FILE, so that a test need not wait 48 h.
import { readFileSync } from "node:fs";

const file = process.env.CLOCK_FILE;
const Real = Date;
let offset = 0;
let readAt = 0;
const now = () => {
  const real = Real.now();
  if (real - readAt > 20) {
    readAt = real;
    try {
      offset = Number(readFileSync(file, "utf8")) || 0;
    } catch {
      offset = 0;
    }
  }
  return real + offset;
};
if (file)
  globalThis.Date = class extends Real {
    constructor(...args) {
      if (args.length) super(...args);
      else super(now());
    }
    static now() {
      return now();
    }
  };
