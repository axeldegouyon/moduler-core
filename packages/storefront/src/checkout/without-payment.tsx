"use client";

import type { PaymentRendererProps } from "@moduler/contracts/browser";
import { ErrorMessage, useTask } from "../client/form.js";
import { useStore } from "../client/store.js";

/** Places the order at once, for a store that is paid another way or tried out. */
export default function WithoutPayment({ start, finish }: PaymentRendererProps) {
  const { t } = useStore();
  const task = useTask(async () => {
    if (await start()) await finish();
  });
  return (
    <div className="mk-payment">
      <ErrorMessage>{task.error}</ErrorMessage>
      <button
        type="button"
        className="mk-button"
        disabled={task.isRunning}
        onClick={() => void task.run()}
      >
        {t("checkout.free")}
      </button>
    </div>
  );
}
