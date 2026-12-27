export const projectLimit = 16;
export function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

// One mailbox only. No recipient lists, URL parameters or encoded delimiters.
export function contactEmail(value?: string) {
  const email = cleanText(value);
  const parts = email.split("@");
  if (parts.length !== 2 || email.length > 254) return;
  const [local, domain] = parts;
  if (local.length > 64 || !/^[a-z0-9_+'-]+(?:\.[a-z0-9_+'-]+)*$/i.test(local))
    return;
  const labels = domain.split(".");
  if (
    labels.length < 2 ||
    !labels.every((label) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label),
    )
  )
    return;
  return email;
}

export function projectRows<T extends { title?: string; category?: string }>(
  items?: T[],
) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((p) => cleanText(p?.title))
    .slice(0, projectLimit)
    .map((p) => ({
      ...p,
      title: cleanText(p.title),
      category: cleanText(p.category) || "Design",
    }));
}

// An explicit empty per-use alt means the editor marked the image as decorative.
export function coverDescription(
  usage?: string,
  description?: string,
  asset?: string,
) {
  return usage ?? (cleanText(description) || asset);
}
