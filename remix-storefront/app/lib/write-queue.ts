export function createWriteQueue() {
  let last: Promise<unknown> = Promise.resolve();

  return <T>(write: () => Promise<T>): Promise<T> => {
    const next = last.then(write, write);
    last = next;
    return next;
  };
}
