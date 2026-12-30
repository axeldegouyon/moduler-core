"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { storeApi } from "../client/api.js";
import { ErrorMessage, Form, Field, Status, useTask } from "../client/form.js";
import { useLinkToken } from "../client/link-token.js";
import { useCart, useStore } from "../client/store.js";
import type { Cart, CartItem } from "@moduler/contracts/shop";
import type { MessageKey } from "../i18n/index.js";
import { Slot } from "../slots/slots.js";
import { Picture } from "./picture.js";

/** Opens the cart; shows how many items it holds. Without a cart to fill, it shows nothing. */
export function CartButton() {
  const { t, config } = useStore();
  const { itemCount, setOpen, isReady, takeKept } = useCart();
  // It is on the pages of the shop, not on those of the checkout: the customer is back.
  useEffect(() => {
    if (isReady) void takeKept().catch(() => undefined);
  }, [isReady, takeKept]);
  if (config.cart.buttons === "buy_now") return null;
  return (
    <button type="button" className="mk-cart-button" onClick={() => setOpen(true)}>
      {t("cart.title")}
      <span className="mk-cart-count" aria-hidden="true">
        {itemCount}
      </span>
      <span className="mk-visually-hidden">{t("cart.count", { count: itemCount })}</span>
    </button>
  );
}

/** The cart beside the page. The browser's dialog keeps the focus inside and closes on Escape. */
export function CartDrawer() {
  const { t, href, config } = useStore();
  const { cart, isOpen, setOpen } = useCart();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (isOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [isOpen]);
  return (
    <dialog
      ref={dialog}
      className="mk-drawer"
      aria-label={t("cart.title")}
      onClose={() => setOpen(false)}
      onClick={(event) => event.target === dialog.current && setOpen(false)}
    >
      {isOpen && (
        <div className="mk-drawer-content">
          <header>
            <h2>{t("cart.title")}</h2>
            <button type="button" className="mk-close" onClick={() => setOpen(false)}>
              {t("common.close")}
            </button>
          </header>
          {cart && cart.items.length > 0 ? (
            <>
              <FreeShippingBar cart={cart} />
              <CartLines cart={cart} />
              <CartTotals cart={cart} />
              <Link
                href={href("/checkout")}
                className="mk-button"
                onClick={() => setOpen(false)}
                prefetch
              >
                {t("cart.checkout")}
              </Link>
              {config.cart.page && (
                <Link
                  href={href("/cart")}
                  className="mk-button-secondary"
                  onClick={() => setOpen(false)}
                >
                  {t("cart.view")}
                </Link>
              )}
            </>
          ) : (
            <p>{t("cart.empty")}</p>
          )}
        </div>
      )}
    </dialog>
  );
}

/** What is missing for free delivery. */
export function FreeShippingBar({ cart }: { cart: Cart }) {
  const { t, money } = useStore();
  const { free_shipping_missing: missing, free_shipping_from: threshold } = cart;
  if (missing === null || threshold === null) return null;
  return (
    <div className="mk-free-shipping">
      <p>
        {missing > 0
          ? t("delivery.freeFrom", { amount: money(missing, cart.currency) })
          : t("delivery.freeReached")}
      </p>
      <progress max={threshold} value={threshold - missing} aria-hidden="true" />
    </div>
  );
}

/** The items of the cart, with their quantity. */
export function CartLines({ cart }: { cart: Cart }) {
  return (
    <ul className="mk-lines">
      {cart.items.map((item) => (
        <CartLine key={item.id} item={item} currency={cart.currency} />
      ))}
    </ul>
  );
}

/** One item of the cart. */
function CartLine({ item, currency }: { item: CartItem; currency: string }) {
  const { t, money, href } = useStore();
  const { change } = useCart();
  const task = useTask(change);
  const { title, quantity } = item;
  const step = (label: MessageKey, target: number, text: string) => (
    <button
      type="button"
      aria-label={t(label, { title })}
      disabled={task.isRunning}
      onClick={() => void task.run(item.id, target)}
    >
      {text}
    </button>
  );
  return (
    <li className="mk-line">
      {item.image && <Picture src={item.image} alt="" width={96} height={96} />}
      <div>
        <Link href={href(`/products/${item.product_path}`)}>{title}</Link>
        {item.variant_title && item.variant_title !== title && <p>{item.variant_title}</p>}
        <Slot name="cart.line" item={item} />
        <div className="mk-quantity">
          {step("cart.decrease", quantity - 1, "−")}
          <output>{quantity}</output>
          {step("cart.increase", quantity + 1, "+")}
        </div>
        <button
          type="button"
          className="mk-link"
          aria-label={t("cart.removeItem", { title })}
          disabled={task.isRunning}
          onClick={() => void task.run(item.id, 0)}
        >
          {t("common.remove")}
        </button>
        <ErrorMessage>{task.error}</ErrorMessage>
      </div>
      <span className="mk-line-total">{money(item.total, currency)}</span>
    </li>
  );
}

/** What the order costs, VAT included. */
export function CartTotals({ cart }: { cart: Cart }) {
  const { t, money } = useStore();
  const amount = (value: number) => money(value, cart.currency);
  return (
    <dl className="mk-totals">
      <dt>{t("cart.subtotal")}</dt>
      <dd>{amount(cart.item_total + cart.discount_total)}</dd>
      {cart.discount_total > 0 && (
        <>
          <dt>{t("cart.discount")}</dt>
          <dd>−{amount(cart.discount_total)}</dd>
        </>
      )}
      <dt>{t("cart.shipping")}</dt>
      <dd>
        {!cart.shipping_option_id
          ? t("cart.shippingLater")
          : cart.shipping_total > 0
            ? amount(cart.shipping_total)
            : t("delivery.free")}
      </dd>
      <dt className="mk-total">{t("cart.total")}</dt>
      <dd className="mk-total">{amount(cart.total)}</dd>
      <dt className="mk-totals-vat">{t("cart.vat", { amount: amount(cart.tax_total) })}</dt>
      <dd />
    </dl>
  );
}

/** Applies a promo or creator code, and says why one is refused. */
export function CodeForm({ cart }: { cart: Cart }) {
  const { t } = useStore();
  const { applyCode } = useCart();
  const removal = useTask(() => applyCode(""));
  const application = useTask(applyCode);
  if (cart.code) {
    return (
      <div className="mk-code">
        <Status>{t("code.applied", { code: cart.code })}</Status>
        <button
          type="button"
          className="mk-link"
          disabled={removal.isRunning}
          onClick={() => void removal.run()}
        >
          {t("common.remove")}
        </button>
      </div>
    );
  }
  return (
    <details className="mk-code">
      <summary>{t("code.label")}</summary>
      {cart.code_refusal && <Status>{t(`code.${cart.code_refusal}`)}</Status>}
      <Form
        submit={t("code.apply")}
        onSubmit={async ({ code }) => {
          const reason = await applyCode(code!.trim());
          if (reason) application.setError(t(`code.${reason}` as MessageKey));
          else application.setError(null);
        }}
      >
        <Field name="code" label={t("code.label")} autoComplete="off" maxLength={64} />
        <ErrorMessage>{application.error}</ErrorMessage>
      </Form>
    </details>
  );
}

/**
 * The cart as a page; the link of a reminder email opens the cart it was sent for. In a store
 * whose cart has no page, it leads to the checkout.
 */
export function CartPage() {
  const { t, href, locale, config } = useStore();
  const router = useRouter();
  const { cart, isReady, setCart } = useCart();
  const token = useLinkToken();
  const [message, setMessage] = useState<MessageKey | null>(null);
  useEffect(() => {
    if (!token) return;
    storeApi<{ cart: Cart | null }>("cart/resume", {
      method: "POST",
      query: { locale },
      body: { token },
    })
      .then((answer) => {
        setCart(answer.cart);
        setMessage(answer.cart ? "cart.resumed" : "cart.gone");
      })
      .catch(() => setMessage("cart.gone"));
  }, [token, locale, setCart]);
  const isLoading = !isReady || token === undefined || Boolean(token && !message);
  const isSkipped = !isLoading && !config.cart.page && message !== "cart.gone";
  useEffect(() => {
    if (isSkipped) router.replace(href("/checkout"));
  }, [isSkipped, router, href]);
  if (isLoading || isSkipped) {
    return <Status>{t("common.loading")}</Status>;
  }
  return (
    <div className="mk-cart-page">
      {message && <Status>{t(message)}</Status>}
      {cart && cart.items.length > 0 ? (
        <>
          <FreeShippingBar cart={cart} />
          <CartLines cart={cart} />
          <CodeForm cart={cart} />
          <CartTotals cart={cart} />
          <Link href={href("/checkout")} className="mk-button">
            {t("cart.checkout")}
          </Link>
        </>
      ) : (
        <p>{t("cart.empty")}</p>
      )}
    </div>
  );
}
