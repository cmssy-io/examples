import { expect, it, vi } from "vitest";
import { createWriteQueue } from "./write-queue";

it("starts a write only after the one before it answered", async () => {
  const inOrder = createWriteQueue();
  let answer = (_value: string) => {};
  const first = inOrder(
    () =>
      new Promise<string>((resolve) => {
        answer = resolve;
      }),
  );
  const second = vi.fn(async () => "second");
  const done = inOrder(second);

  await vi.waitFor(() => expect(answer.name).toBe(""));
  expect(second).not.toHaveBeenCalled();
  answer("first");

  expect(await first).toBe("first");
  expect(await done).toBe("second");
});

it("goes on after a write that failed, and gives the failure to its caller", async () => {
  const inOrder = createWriteQueue();
  const failed = inOrder(async () => {
    throw new Error("refused");
  });
  const next = inOrder(async () => "next");

  await expect(failed).rejects.toThrow("refused");
  expect(await next).toBe("next");
});
