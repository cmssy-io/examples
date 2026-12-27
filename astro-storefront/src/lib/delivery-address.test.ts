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
    const cart = createAddressSync();
    expect(await cart.sync(address, send)).toBe(false);
    expect(cart.holds(address)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("sends a US address once it names the state", async () => {
    const send = vi.fn(async () => true);
    const address = { ...warsaw, country: "US", region: "NY" };
    await createAddressSync().sync(address, send);
    expect(send).toHaveBeenCalledExactlyOnceWith(address);
  });

  it("sends the same address once and a changed one again", async () => {
    const send = vi.fn(async () => true);
    const cart = createAddressSync();
    expect(cart.holds(warsaw)).toBe(false);
    expect(await cart.sync(warsaw, send)).toBe(true);
    expect(cart.holds({ ...warsaw })).toBe(true);
    expect(await cart.sync({ ...warsaw }, send)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);

    expect(cart.holds(oslo)).toBe(false);
    await cart.sync(oslo, send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(oslo);
  });

  it("does not hold a refused address and sends it again", async () => {
    const send = vi.fn(async () => false);
    const cart = createAddressSync();
    expect(await cart.sync(warsaw, send)).toBe(false);
    expect(cart.holds(warsaw)).toBe(false);
    await cart.sync(warsaw, send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  function slowCart() {
    const answers: (() => void)[] = [];
    const send = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          answers.push(() => resolve(true));
        }),
    );
    return { answers, send };
  }

  it("waits for the address in flight and then sends only the newest", async () => {
    const { answers, send } = slowCart();
    const cart = createAddressSync();
    void cart.sync(warsaw, send);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const skipped = cart.sync({ ...warsaw, city: "Gdynia" }, send);
    const done = cart.sync(oslo, send);
    await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(1);

    answers[0]();
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    answers[1]();
    expect(await skipped).toBe(false);
    expect(await done).toBe(true);
    expect(send.mock.calls).toEqual([[warsaw], [oslo]]);
  });

  it("drops a waiting address once the form no longer names it", async () => {
    const { answers, send } = slowCart();
    const cart = createAddressSync();
    void cart.sync(warsaw, send);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const dropped = cart.sync(oslo, send);
    await cart.sync({ ...oslo, country: "US" }, send);

    answers[0]();
    expect(await dropped).toBe(false);
    expect(send.mock.calls).toEqual([[warsaw]]);
  });
});
