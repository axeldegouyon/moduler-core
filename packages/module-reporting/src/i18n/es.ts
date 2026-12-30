import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the operators are alerted about, in Spanish. */
export const alerts: TextsLike<typeof en.alerts> = {
  "lowMargin.title": "Productos por debajo del margen que ha fijado",
  "lowMargin.text": "{products}",
};

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "menu.economics": "Márgenes y beneficios",
  "menu.results": "Resultados",

  "economics.title": "Rentabilidad por producto",
  "economics.none":
    "Indique el coste de sus productos, en la página «Envíos y proveedores», para ver sus márgenes.",
  "economics.price": "Precio sin IVA",
  "economics.cost": "Coste del producto y del envío",
  "economics.fees": "Comisiones de pago",
  "economics.returns": "Devoluciones",
  "economics.margin": "Margen",
  "economics.low": "por debajo del mínimo",
  "economics.breakEvenRoas": "ROAS de equilibrio",
  "economics.breakEvenCpa": "CPA de equilibrio",
  "economics.targetRoas": "ROAS objetivo",

  "pnl.title": "Resultado diario",
  "pnl.from": "Desde",
  "pnl.to": "Hasta",
  "pnl.enter": "Introducir gasto publicitario",
  "pnl.enterTitle": "Introducir el gasto publicitario de un día",
  "pnl.enterText": "Si vuelve a introducir un día, se sustituye.",
  "pnl.saved": "Gasto guardado",
  "pnl.import": "Importar gastos",
  "pnl.importText": "Columnas: {columns}. Los días se escriben AAAA-MM-DD.",
  "pnl.imported": "Gastos importados",
  "pnl.none": "No hay días en este periodo.",
  "pnl.day": "Día",
  "pnl.channel": "Canal",
  "pnl.orders": "Pedidos",
  "pnl.revenue": "Ingresos sin IVA",
  "pnl.products": "Productos",
  "pnl.shipping": "Envío",
  "pnl.refunds": "Reembolsos",
  "pnl.fees": "Comisiones",
  "pnl.ads": "Publicidad",
  "pnl.mer": "MER",
  "pnl.profit": "Beneficio",
  "pnl.cause": "Causa",
  "pnl.explain": "Explicar",
  "pnl.explainTitle": "¿Qué explica el {day}?",
  "pnl.noteSaved": "Nota guardada",
  "setting.paymentFeePercent": "Comisión de pago (%)",
  "setting.paymentFeeFixed": "Comisión de pago por pedido",
  "setting.returnAllowancePercent": "Parte del precio reservada a devoluciones (%)",
  "setting.targetProfitPerOrder": "Beneficio objetivo por pedido",
  "setting.breakEvenRoasAlert": "ROAS de equilibrio máximo aceptado",
  "setting.marginFloorPercent": "Margen mínimo aceptado (%)",
};
