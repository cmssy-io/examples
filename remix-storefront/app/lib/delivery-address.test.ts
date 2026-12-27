import { describe, expect, it, vi } from "vitest";
import type { ShippingAddressInput } from "../graphql/generated/graphql";
import { createAddressSync, readAddress } from "./delivery-address";

const warsaw: ShippingAddressInput = {
  name: "Jan Test",
  company: null,
  line1: "Prosta 1",
  line2: null,
  postalCode: "00-001",
  city: "Warszawa",
  region: null,
  country: "PL",
  phone: null,
  vatId: null,
};
const oslo = { ...warsaw, city: "Oslo", country: "NO" };

describe("readAddress", () => {
  it("trims every field, upper-cases the country and sends an empty field as null", () => {
    const form = new FormData();
    for (const [key, value] of Object.entries({
      name: " Jan Test ",
      company: " ",
      line1: "Prosta 1",
      line2: "m. 2",
      postalCode: "00-001",
      city: "Warszawa",
      region: "Mazowieckie",
      country: " pl ",
      phone: "500100200",
      vatId: "PL1",
    }))
      form.set(key, value);

    expect(readAddress(form)).toEqual({
      name: "Jan Test",
      company: null,
      line1: "Prosta 1",
      line2: "m. 2",
      postalCode: "00-001",
      city: "Warszawa",
      region: "Mazowieckie",
      country: "PL",
      phone: "500100200",
      vatId: "PL1",
    });
  });
});

describe("createAddressSync", () => {
  it.each([
    ["name", { ...warsaw, name: "" }],
    ["street", { ...warsaw, line1: "" }],
    ["postal code", { ...warsaw, postalCode: "" }],
    ["city", { ...warsaw, city: "" }],
    ["country", { ...warsaw, country: "" }],
    ["second letter of the country", { ...warsaw, country: "P" }],
    ["state in the US", { ...warsaw, country: "US" }],
  ])("sends nothing without the %s", async (_name, address) => {
    const send = vi.fn(async () => true);
    await createAddressSync()(address, send);
    expect(send).not.toHaveBeenCalled();
  });

  it("sends a US address once it names the state", async () => {
    const send = vi.fn(async () => true);
    const address = { ...warsaw, country: "US", region: "NY" };
    await createAddressSync()(address, send);
    expect(send).toHaveBeenCalledExactlyOnceWith(address);
  });

  it("sends the same address once and a changed one again", async () => {
    const send = vi.fn(async () => true);
    const sync = createAddressSync();
    await sync(warsaw, send);
    await sync({ ...warsaw }, send);
    expect(send).toHaveBeenCalledTimes(1);
    await sync(oslo, send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(oslo);
  });

  it("sends a refused address again", async () => {
    const send = vi.fn(async () => false);
    const sync = createAddressSync();
    await sync(warsaw, send);
    await sync(warsaw, send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("waits for the address in flight and then sends only the newest", async () => {
    const answers: (() => void)[] = [];
    const send = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          answers.push(() => resolve(true));
        }),
    );
    const sync = createAddressSync();
    void sync(warsaw, send);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    void sync({ ...warsaw, city: "Gdynia" }, send);
    const done = sync(oslo, send);
    await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(1);

    answers[0]();
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    answers[1]();
    await done;
    expect(send.mock.calls).toEqual([[warsaw], [oslo]]);
  });
});
