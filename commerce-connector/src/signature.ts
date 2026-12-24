import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_MS = 300_000;

export function sign(secret: string, body: string, timestamp: number) {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest();
}

// The header is `t=<milliseconds>,v1=<hex>`, with a second v1 while a secret is
// being rotated. Verify the raw body, before parsing it. The time limit stops a
// captured request from being replayed later.
export function verify(secret: string, body: string, header: string | undefined, now = Date.now()) {
  const match = /^t=(\d{1,15})((?:,v1=[a-f0-9]{64})+)$/.exec(header ?? "");
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (Math.abs(now - timestamp) > TOLERANCE_MS) return false;
  const expected = sign(secret, body, timestamp);
  return match[2]!
    .split(",v1=")
    .slice(1)
    .some((value) => timingSafeEqual(expected, Buffer.from(value, "hex")));
}
