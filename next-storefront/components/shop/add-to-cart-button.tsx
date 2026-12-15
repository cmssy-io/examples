"use client";

import { useState } from "react";
import { useCart } from "@/components/shop/cart-provider";
import { useCartUi } from "./cart-ui";
import { PlusIcon } from "./ui/icons";
import styles from "./catalog.module.css";
import { useShopCopy } from "./locale-ui";

export function AddToCartButton({
  recordId,
  name,
  label,
}: {
  recordId: string;
  name: string;
  label?: string;
}) {
  const copy = useShopCopy();
  const { preview, addToCart } = useCart();
  const { announceAdded, openDrawer } = useCartUi();

  const [adding, setAdding] = useState(false);

  return (
    <button
      type="button"
      className={styles.add}
      aria-label={`${adding ? copy.adding : (label ?? copy.add)} - ${name}`}
      title={preview ? copy.previewReadOnly : (label ?? copy.add)}
      disabled={preview || adding}
      onClick={async () => {
        setAdding(true);
        try {
          if (await addToCart(recordId, 1)) announceAdded(recordId, name);
          else openDrawer();
        } finally {
          setAdding(false);
        }
      }}
    >
      {adding ? <span className={styles.spinner} /> : <PlusIcon />}
    </button>
  );
}
