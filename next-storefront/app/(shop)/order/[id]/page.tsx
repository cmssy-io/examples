import Link from "next/link";
import { fetchOrderByToken, getMyOrder } from "@/services/orders";
import { currentUser } from "@/lib/cmssy/session";
import { AccountOrder } from "@/components/shop/account-order";
import { OrderReceipt, paymentLabel } from "@/components/shop/order-receipt";
import { PayOrderButton } from "@/components/shop/pay-order-button";
import { OrderCustomFields } from "@/components/shop/order-fields";
import { OrderReturns } from "@/components/shop/order-returns";
import { fetchShopSettings, pageTitle } from "@/services/site";
import { paymentAction, payOnline } from "@/lib/stripe";
import { localePath, shopLocale } from "@/lib/locale";
import { copyFor } from "@/lib/shop-copy";
import styles from "@/components/shop/order.module.css";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { locale } = await shopLocale();
  return {
    title: await pageTitle(copyFor(locale).orderConfirmation),
    robots: { index: false },
  };
}

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string; paid?: string | string[] }>;
}) {
  const { id } = await params;
  const { token, paid } = await searchParams;
  const { locale, defaultLocale } = await shopLocale();
  const href = (path: string) => localePath(path, locale, defaultLocale);
  const copy = copyFor(locale);
  const { orderFields } = await fetchShopSettings();

  if (!token) {
    const user = await currentUser();
    const order = user ? await getMyOrder(id) : null;
    if (!order) {
      return (
        <div className={`shop-card ${styles.notFound}`}>
          <h1>{copy.orderNotAvailable}</h1>
          <p className="shop-muted">{copy.orderNotAvailableHint}</p>
          <Link className="shop-btn" href={href("/account")}>
            {copy.goToAccount}
          </Link>
        </div>
      );
    }
    return (
      <AccountOrder
        order={order}
        action={paymentAction(order, payOnline(), paid)}
        orderFields={orderFields}
      />
    );
  }

  const order = await fetchOrderByToken(id, token);

  if (!order) {
    return (
      <div className={`shop-card ${styles.notFound}`}>
        <h1>{copy.orderNotFound}</h1>
        <p className="shop-muted">{copy.orderLinkExpired}</p>
        <Link className="shop-btn" href={href("/account")}>
          {copy.goToAccount}
        </Link>
      </div>
    );
  }

  const action = paymentAction(order, payOnline(), paid);
  return (
    <div className={styles.page}>
      <div className={styles.head}>
        {order.state !== "canceled" ? (
          <span className={styles.mark} aria-hidden>
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </span>
        ) : null}
        <h1 className={styles.title}>
          {order.state === "canceled" ? copy.orderCanceled : copy.orderPlaced}
        </h1>
        <p className={styles.subtitle}>
          {order.orderNumber ? (
            <>
              {copy.order}{" "}
              <span className={styles.strong}>#{order.orderNumber}</span>
              {" · "}
            </>
          ) : null}
          {order.poNumber ? (
            <>
              {copy.po} <span className={styles.strong}>{order.poNumber}</span>
              {" · "}
            </>
          ) : null}
          {copy.email}{" "}
          <span className={styles.strong}>{order.customerEmail}</span>
        </p>
        <span className={styles.badge}>{paymentLabel(order, copy)}</span>
        {action === "check" ? (
          <p className={styles.subtitle}>
            {copy.paymentConfirming}{" "}
            <Link
              className={styles.strong}
              href={href(
                `/order/${order.id}?token=${encodeURIComponent(token)}`,
              )}
            >
              {copy.checkOrderStatus}
            </Link>
          </p>
        ) : null}
      </div>

      <OrderReceipt order={order} copy={copy} locale={locale} />

      <OrderReturns order={order} accessToken={token} />

      <OrderCustomFields
        values={order.customFields}
        fields={orderFields}
        locale={{ locale, defaultLocale }}
        copy={copy}
      />

      {order.customerNote ? (
        <div className={styles.meta}>
          <div className={styles.metaRow}>
            <span className={styles.metaLabel}>{copy.note}</span>
            <span>{order.customerNote}</span>
          </div>
        </div>
      ) : null}

      <div className={styles.actions}>
        {action === "pay" ? (
          <PayOrderButton orderId={order.id} token={token} />
        ) : null}
        <Link className="shop-btn shop-btn-primary" href={href("/c/all")}>
          {copy.continueShopping}
        </Link>
        {order.invoiceUrl ? (
          <a className="shop-btn" href={order.invoiceUrl}>
            {copy.downloadInvoice}
          </a>
        ) : null}
      </div>

      <p className="shop-muted" style={{ textAlign: "center", marginTop: 16 }}>
        {copy.keepThisLink}
      </p>
    </div>
  );
}
