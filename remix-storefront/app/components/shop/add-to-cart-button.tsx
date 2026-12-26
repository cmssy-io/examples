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
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  return (
    <>
      <button
        type="button"
        className={styles.add}
        title={copy.add}
        aria-label={(adding ? copy.adding : copy.add) + " - " + name}
        disabled={adding}
        onClick={async () => {
          setFailed(false);
          setAdding(true);
          try {
            if (await addToCart(recordId, 1)) announceAdded(recordId, name);
            else setFailed(true);
          } catch {
            setFailed(true);
          } finally {
            setAdding(false);
          }
        }}
      >
        {adding ? "…" : <PlusIcon />}
      </button>
      {failed && (
        <span role="alert" className={styles.addError}>
          {copy.addFailed}
        </span>
      )}
    </>
  );
}
