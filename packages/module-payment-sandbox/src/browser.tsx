"use client";

import type { ConfirmPayment, PaymentRendererProps } from "@moduler/config/browser";

/** Two buttons in the place of a bank. They are in English, because no customer sees them. */
export default function SandboxPayment({ start, finish, fail }: PaymentRendererProps) {
  const pay = async () => {
    fail(null);
    if (await start()) await finish();
  };
  return (
    <div>
      <button type="button" className="mk-button" onClick={() => void pay()}>
        Sandbox: pay
      </button>{" "}
      <button type="button" className="mk-button" onClick={() => fail()}>
        Sandbox: fail
      </button>
    </div>
  );
}

/** The bank of the sandbox never asks anything about a saved card. */
export const confirmPayment: ConfirmPayment = async () => true;
