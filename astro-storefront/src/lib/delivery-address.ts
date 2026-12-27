import type { ShippingAddressInput } from "../graphql/generated/graphql";

const REGION_REQUIRED = new Set(["US", "CA", "AU"]);

export function needsRegion(country: string): boolean {
  return REGION_REQUIRED.has(country);
}

export function readAddress(form: FormData): ShippingAddressInput {
  const value = (key: string) => String(form.get(key) ?? "").trim();
  return {
    name: value("name"),
    company: value("company") || null,
    line1: value("line1"),
    line2: value("line2") || null,
    postalCode: value("postalCode"),
    city: value("city"),
    region: value("region") || null,
    country: value("country").toUpperCase(),
    phone: value("phone") || null,
    vatId: value("vatId") || null,
  };
}

function isComplete(address: ShippingAddressInput): boolean {
  return Boolean(
    address.name &&
    address.line1 &&
    address.postalCode &&
    address.city &&
    /^[A-Z]{2}$/.test(address.country) &&
    (address.region || !needsRegion(address.country)),
  );
}

type SendAddress = (address: ShippingAddressInput) => Promise<boolean>;

export function createAddressSync() {
  let sent: string | null = null;
  let queue: Promise<void> = Promise.resolve();

  return (address: ShippingAddressInput, send: SendAddress): Promise<void> => {
    if (!isComplete(address)) return queue;
    const key = JSON.stringify(address);
    if (key === sent) return queue;
    sent = key;
    queue = queue.then(async () => {
      if (sent !== key) return;
      const accepted = await send(address);
      if (!accepted && sent === key) sent = null;
    });
    return queue;
  };
}
