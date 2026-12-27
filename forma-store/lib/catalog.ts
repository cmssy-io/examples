type Entry = { record?: string; price?: number; name?: string };

export function catalogProducts<T extends Entry>(items: T[]) {
  const ids = items.map((item) => item?.record?.trim().toLowerCase());
  return items.flatMap((item, i) => {
    const id = ids[i];
    const value = item?.price;
    const name = item?.name?.trim();
    if (
      !name ||
      !id ||
      !/^[a-f0-9]{24}$/.test(id) ||
      ids.indexOf(id) !== ids.lastIndexOf(id) ||
      typeof value !== "number" ||
      value <= 0 ||
      !Number.isFinite(value) ||
      Number(value.toFixed(2)) !== value
    )
      return [];
    const cents = Math.round(value * 100);
    if (!Number.isSafeInteger(cents * 20 * 12)) return [];
    return [{ ...item, id, name, cents }];
  });
}
