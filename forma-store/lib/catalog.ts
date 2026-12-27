// GraphQL Int, in minor currency units.
export const maxTotal = 2_147_483_647;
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
    if (cents > maxTotal) return [];
    return [{ ...item, id, name, cents }];
  });
}

// An empty per-use alt is an explicit decorative choice.
export function photoDescription(
  photo?: { altText?: string; alt?: string } | null,
  description?: string,
) {
  return photo?.altText ?? (description?.trim() || photo?.alt);
}
