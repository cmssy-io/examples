import { useState } from "react";
import { useCart } from "./cart-provider";
import { useCartUi } from "./cart-ui";
import { useShopCopy } from "./locale-ui";
import { PlusIcon } from "./ui/icons";
import styles from "./catalog.module.css";

export function AddToCartButton({
  recordId,
  name,
}: {
  recordId: string;
  name: string;
}) {
  const copy = useShopCopy();
  const { addToCart } = useCart();
  const { announceAdded } = useCartUi();
  const [adding, setAdding] = useState(false);

  return (
    <button
      type="button"
      className={styles.add}
      title={copy.add}
      aria-label={(adding ? copy.adding : copy.add) + " - " + name}
      disabled={adding}
      onClick={async () => {
        setAdding(true);
        try {
          if (await addToCart(recordId, 1)) announceAdded(name);
        } finally {
          setAdding(false);
        }
      }}
    >
      {adding ? "…" : <PlusIcon />}
    </button>
  );
}
