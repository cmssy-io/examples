import { afterEach, expect, it, vi } from "vitest";
import { ttlCache } from "./ttl-cache";

afterEach(() => {
  vi.useRealTimers();
});

it("expires a channel probe at the earlier of the price change and normal TTL", async () => {
  vi.useFakeTimers();
  const read = ttlCache<number>(60_000, (deadline) => deadline);
  const probe = vi.fn(async () => Date.now() + 120_000);
  probe.mockResolvedValueOnce(Date.now() + 2_000);
  const first = read("trade", probe);
  expect(read("trade", probe)).toBe(first);
  await first;
  vi.advanceTimersByTime(1_999);
  expect(read("trade", probe)).toBe(first);
  vi.advanceTimersByTime(1);
  const second = read("trade", probe);
  expect(second).not.toBe(first);
  await second;
  vi.advanceTimersByTime(60_000);
  await read("trade", probe);
  expect(probe).toHaveBeenCalledTimes(3);
});

it("retries after a failed deadline calculation", async () => {
  const read = ttlCache<number>(60_000, (value) => {
    if (!value) throw new Error("bad deadline");
    return null;
  });
  await expect(read("key", async () => 0)).rejects.toThrow("bad deadline");
  expect(await read("key", async () => 1)).toBe(1);
  expect(await read("key", async () => 2)).toBe(1);
});
