# Ship the orders

The module `product-physical` brings the products that are delivered. Once it is on, **Configuration**, **Shipping and suppliers** says who ships the orders. The switch **External supplier** changes it at any time, for the next orders:

| | On | Off |
|---|---|---|
| Who ships | A supplier | You |
| Where orders go | To the supplier, by themselves | To **Orders**, **To ship** |
| Shipping prices | The rates of the supplier | The ones you write on this page |
| Stock | The supplier's, read by the store | The stock of the product pages |
| Products | Each one is mapped to the supplier's | Nothing to map |

The orders in progress stay with the one that has them. A customer who is paying during the change chooses the shipping again when their method no longer exists.

## Ship them yourself

1. Turn **External supplier** off.
2. Write the shipping methods, with one price per line: the countries, the heaviest parcel in grams, the price. For example `fr be 2000 4.90`, then `* 2000 9.90` for all the others. A heavier parcel, or a country without a line, is not delivered.
3. Fill in the stock of the products. Their weights are in the product pages.
4. If you follow your margins, give the cost of the products at the bottom of the page.

For each order of **To ship**, print the **packing slip**, change the status as you go, and add the parcel with its tracking number. The customer gets the usual email at each step.

## Change a status

The page of an order lets you set any status at any time, even an earlier one, with a supplier or without.

- The customer gets the email of this status.
- The changes that the supplier sends later still apply.
- An order whose status you change before it leaves is not sent to the supplier any more: you take care of it.
- **Cancelled** does not refund the customer. To cancel, refund and tell the supplier at once, cancel the order at the top of its page.

The page keeps who changed what, and when.

## Place orders by hand

For a supplier without a module: add a supplier with the module **By hand**, and write its shipping prices on the same page. Every order then waits in **To ship**. Place it on the supplier's website, then choose **Placed by hand** and give the reference. Change the status as it moves on.

## Connect a supplier

A supplier is a [module](modules.md#write-a-module) of the family `supplier`. Its code is one class that implements `SupplierGateway`. The tests of Moduler have one that is not real, [`tests/support/supplier/`](../../tests/support/supplier/adapter.ts): its code is an example. It also needs the [two scripts](modules.md#its-data) of every module.

### 1. Write the module

```ts
// local/modules/supplier-sample/src/index.ts
import { defineModule, z } from "@moduler/sdk";

export default defineModule({
  family: "supplier",
  name: "sample",
  title: "Sample",
  settings: z.strictObject({ account: z.string().min(1) }),
  secrets: ["apiKey"],
});
```

```ts
// local/modules/supplier-sample/src/server.ts
import { defineServer } from "@moduler/sdk/service";
import { SampleSupplier } from "./adapter.ts";
import sample from "./index.ts";

export default defineServer(sample, ({ settings, secrets }) =>
  new SampleSupplier({ account: settings.account, apiKey: secrets.apiKey! }),
);
```

The adapter translates the statuses of the supplier:

```ts
import { StatusMap } from "@moduler/sdk/service";

const statuses = new StatusMap({
  NEW: { stage: "RECEIVED" },
  PACKING: { stage: "PREPARING" },
  SENT: { stage: "SHIPPED" },
  DONE: { stage: "DELIVERED" },
  BLOCKED: { hold: true },
});
```

| Rule | Why |
|---|---|
| `placeOrder` returns the first order when it receives the same `idempotencyKey` again | A retry never ships twice |
| `getOrderSnapshot` translates the status with a `StatusMap`; an unknown status becomes a hold | Customers never see a supplier's code |
| Rates have weights in grams, `weightFromG` included and `weightToG` excluded, and delays in working days | Checkout reads them as they are |
| `capabilities()` says what the supplier cannot do | Moduler never calls it, and asks an operator instead |
| `verifyCallback` compares the signature in constant time and returns `null` when it is wrong | A forged callback changes nothing |
| Throw `new SupplierError(message, false)` when the same request can never succeed | The order goes to the operator without two useless retries |
| No customer data in an error message | It is logged and sent in alerts |

Give every request a timeout. After three failures, an order waits in **To ship** and the operator is alerted.

### 2. Prove it

`supplierContract` has the tests that every adapter must pass, in the folder [`tests/contracts/`](../../tests/contracts/supplier.ts) of [Moduler Core](modules.md#prove-it). Run them on recorded answers of the supplier, without any personal data.

```ts
import { supplierContract } from "@moduler/tests/contracts";

describe("supplier contract", () => {
  for (const { name, run } of supplierContract(createHarness)) it(name, run);
});
```

`createHarness` returns the adapter, an order it accepts, and functions that change a status, count the orders and sign a callback. `SupplierHarness` describes them.

### 3. Give it the orders

1. In **Configuration**, **Modules and themes**, turn the module on.
2. In **Shipping and suppliers**, turn **External supplier** on and add the supplier: its module, its name, the country it ships from, its account and its keys. It gets no order yet.
3. Map the products on the same page: each variant needs the supplier's SKU and cost, by hand or from a CSV. [An imported file](import-export.md) maps them to the active supplier.
4. **Activate** it. The store reads its shipping rates and its stock first. Nothing changes when a key, a rate or a product of the current supplier is missing.

A delivery method without a rate for a country and a weight is not offered. The callbacks of the supplier go to the address that the page of the modules shows. Without callbacks, orders are read every two hours.

### Change supplier

One supplier is active at a time, and it gets every new order. Orders already sent stay with the supplier that has them, and are followed until they are delivered: leave its module on until then.

Activate the new one at a quiet moment. The module of a supplier never changes. To use another one, add another supplier.
