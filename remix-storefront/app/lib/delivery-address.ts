import type { ShippingAddressInput } from "../graphql/generated/graphql";
import { createWriteQueue } from "./write-queue";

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

export function isCompleteAddress(address: ShippingAddressInput): boolean {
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
  const inOrder = createWriteQueue();

  return {
    holds(address: ShippingAddressInput): boolean {
      return JSON.stringify(address) === sent;
    },
    async sync(
      address: ShippingAddressInput,
      send: SendAddress,
    ): Promise<boolean> {
      if (!isCompleteAddress(address)) {
        sent = null;
        return false;
      }
      const key = JSON.stringify(address);
      if (key === sent) return true;
      sent = key;
      return inOrder(async () => {
        if (sent !== key) return false;
        const accepted = await send(address);
        if (!accepted && sent === key) sent = null;
        return accepted;
      });
    },
  };
}
