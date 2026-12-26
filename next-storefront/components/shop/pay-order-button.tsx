"use client";

import { useCart } from "./cart-provider";

import { useState } from "react";
import { payMyOrderAction, payOrderAction } from "@/lib/actions/cart";
import { actionErrorMessage, ActionResultError } from "@/lib/action-errors";
import { useShopCopy } from "./locale-ui";

export function PayOrderButton({
  orderId,
  token,
}: {
  orderId: string;
  token?: string;
}) {
  const copy = useShopCopy();
  const { preview } = useCart();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setPending(true);
    setError(null);
    try {
      const result = token
        ? await payOrderAction(orderId, token)
        : await payMyOrderAction(orderId);
      if ("error" in result) throw new ActionResultError(result.error);
      window.location.assign(result.url);
    } catch (cause) {
      setError(actionErrorMessage(cause, copy.checkoutFailed));
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="shop-btn shop-btn-primary"
        title={preview ? copy.previewReadOnly : undefined}
        disabled={preview || pending}
        onClick={pay}
      >
        {pending ? copy.redirectingToPayment : copy.payNow}
      </button>
      {error ? <span className="shop-error">{error}</span> : null}
    </>
  );
}
