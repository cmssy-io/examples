"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ProductImage } from "./ui/product-image";
import { useCart } from "@/components/shop/cart-provider";
import { selectionLabel } from "@/lib/variants";
import { useCartUi } from "./cart-ui";
import { useLocalePath, useMoney, useShopCopy } from "./locale-ui";
import styles from "./cart-drawer.module.css";
import { useProductName } from "./product-names";

import { CartIcon, CloseIcon } from "./ui/icons";

export function CartDrawer() {
  const localePath = useLocalePath();
  const copy = useShopCopy();
  const productName = useProductName();
  const { cart, itemCount, error, signInRequired } = useCart();
  const { drawerOpen, toastName, closeDrawer, dismissToast } = useCartUi();
  const money = useMoney(cart?.currency);

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (drawerOpen) node?.showModal();
    return () => node?.close();
  }, [drawerOpen]);

  if (!drawerOpen) return null;
  const items = cart?.items ?? [];

  return (
    <dialog
      ref={dialog}
      className={styles.overlay}
      aria-label={copy.cart}
      onCancel={closeDrawer}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeDrawer();
      }}
    >
      <div className={styles.panel}>
        <div className={styles.head}>
          <span className={styles.title}>
            <CartIcon />
            {copy.cart} · {itemCount}{" "}
            {itemCount === 1 ? copy.itemOne : copy.itemMany}
          </span>
          <button
            type="button"
            className={styles.close}
            onClick={closeDrawer}
            aria-label={copy.closeCart}
          >
            <CloseIcon />
          </button>
        </div>

        {error && !toastName && (
          <div className={`shop-error ${styles.notice}`} role="alert">
            {error}
            {signInRequired && (
              <Link href={localePath("/account")} onClick={closeDrawer}>
                {copy.signIn}
              </Link>
            )}
          </div>
        )}
        {toastName ? (
          <div className={styles.toast} role="status">
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
            <span>
              {copy.addedToCart} -{" "}
              <span className={styles.toastName}>{toastName}</span>
            </span>
            <button
              type="button"
              className={styles.close}
              onClick={dismissToast}
              aria-label={copy.dismiss}
            >
              <CloseIcon />
            </button>
          </div>
        ) : null}
        <div className={styles.lines}>
          {items.length === 0 ? (
            <div className={styles.empty}>
              <CartIcon />
              <p>{copy.cartEmpty}</p>
              <Link
                className="shop-btn shop-btn-primary"
                href={localePath("/c/all")}
                onClick={closeDrawer}
              >
                {copy.browseCatalog}
              </Link>
            </div>
          ) : (
            items.map((item) => {
              const options = selectionLabel(item.variantSelections);
              return (
                <div key={item.id} className={styles.line}>
                  <ProductImage
                    className={styles.thumb}
                    src={item.snapshot.imageUrl}
                    code={item.snapshot.sku?.slice(0, 4) ?? ""}
                    sizes="76px"
                  />
                  <div className={styles.body}>
                    <div className={styles.name}>
                      {productName(item.recordId, item.snapshot.name)}
                    </div>
                    {item.snapshot.sku ? (
                      <div className={styles.sku}>{item.snapshot.sku}</div>
                    ) : null}
                    {options ? (
                      <div className={styles.options}>{options}</div>
                    ) : null}
                    <div className={styles.lineFoot}>
                      <span className={styles.qty}>
                        {copy.qty} {item.quantity}
                      </span>
                      <span className={styles.lineTotal}>
                        {money(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {items.length > 0 ? (
          <div className={styles.foot}>
            <div className={styles.row}>
              <span>{copy.netSubtotal}</span>
              <span className={styles.rowValue}>
                {money(cart?.subtotal ?? 0)}
              </span>
            </div>
            <div className={styles.total}>
              <span>{copy.totalGross}</span>
              <span>{money(cart?.totalGross ?? 0)}</span>
            </div>
            <Link
              href={localePath("/cart")}
              className={`shop-btn shop-btn-primary ${styles.checkout}`}
              onClick={closeDrawer}
            >
              {copy.goToCheckout}
            </Link>
            <button
              type="button"
              className={`shop-btn ${styles.continue}`}
              onClick={closeDrawer}
            >
              {copy.continueShopping}
            </button>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
