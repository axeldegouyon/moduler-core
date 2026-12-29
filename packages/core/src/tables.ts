import type {
  AuditLogTable,
  AuthLogTable,
  OperatorCredentialTable,
  OperatorSessionTable,
  OperatorTable,
  OperatorTwoFactorTable,
  OperatorVerificationTable,
  SignInThrottleTable,
} from "./accounts/tables.js";
import type { PathRecordTable } from "./addresses/tables.js";
import type {
  AffiliatePayoutTable,
  AffiliateTable,
  CommissionEntryTable,
} from "./affiliates/tables.js";
import type { OperatorNoticeTable } from "./alerts/tables.js";
import type { CartLineTable, CartTable } from "./cart/tables.js";
import type {
  ApprovedClaimTable,
  CategoryTable,
  CategoryTextTable,
  ManufacturerTable,
  ProductCategoryTable,
  ProductMediaTable,
  ProductOptionTable,
  ProductOptionValueTable,
  ProductSafetyTable,
  ProductTable,
  ProductTextTable,
  VariantComponentTable,
  VariantOptionValueTable,
  VariantTable,
} from "./catalog/tables.js";
import type { CustomerAddressTable, CustomerTable } from "./customers/tables.js";
import type { PaymentDisputeTable } from "./disputes/tables.js";
import type { EmailLogTable, EmailTextTable } from "./emails/tables.js";
import type { BrowsingEventTable, EventDeliveryTable, EventOutboxTable } from "./events/tables.js";
import type { InvoiceSeriesTable, InvoiceTable, InvoiceVatLineTable } from "./invoices/tables.js";
import type { MediaFileTable, MediaTextTable } from "./media/tables.js";
import type {
  OrderAddressTable,
  OrderChangeLineTable,
  OrderChangeTable,
  OrderDiscountTable,
  OrderLineTable,
  OrderShippingTable,
  OrderTable,
  ReturnLineTable,
  ReturnTable,
  WithdrawalStatementLineTable,
  WithdrawalStatementTable,
} from "./orders/tables.js";
import type { PageMediaTable, PageTable, PageTextTable } from "./pages/tables.js";
import type { PaymentCustomerTable, PaymentTable, RefundTable } from "./payments/tables.js";
import type {
  PriceChangeTable,
  PriceListPriceTable,
  PriceListTable,
  VariantPriceTable,
} from "./prices/tables.js";
import type { ConsentRecordTable, PrivacyRequestTable } from "./privacy/tables.js";
import type {
  PromotionCodeTable,
  PromotionTable,
  PromotionTargetTable,
} from "./promotions/tables.js";
import type { AdSpendDayTable, PnlDayNoteTable } from "./reporting/tables.js";
import type { ReviewInviteTable, ReviewPhotoTable, ReviewTable } from "./reviews/tables.js";
import type { SearchEntryTable } from "./search/tables.js";
import type { StoreModuleTable, StoreSettingTable } from "./settings/tables.js";
import type { ShopPictureTable, ShopTextTable } from "./shop/tables.js";
import type { StockLevelTable, StockLocationTable, StockReservationTable } from "./stock/tables.js";
import type { SubscriptionRenewalTable, SubscriptionTable } from "./subscriptions/tables.js";
import type {
  OrderStageEventTable,
  ShipmentLineTable,
  ShipmentTable,
  ShippingMethodTable,
  ShippingRateTable,
  SupplierOrderLineTable,
  SupplierOrderTable,
  SupplierProductTable,
  SupplierTable,
} from "./supply/tables.js";
import type { InboundWebhookTable, WebhookEndpointTable } from "./webhooks/tables.js";

/** Every table of the store. Only the feature of a table writes in it; the others may read it. */
export interface Tables {
  // accounts
  operator: OperatorTable;
  operator_session: OperatorSessionTable;
  operator_credential: OperatorCredentialTable;
  operator_two_factor: OperatorTwoFactorTable;
  operator_verification: OperatorVerificationTable;
  sign_in_throttle: SignInThrottleTable;
  audit_log: AuditLogTable;
  auth_log: AuthLogTable;
  // addresses
  path_record: PathRecordTable;
  // affiliates
  affiliate: AffiliateTable;
  affiliate_payout: AffiliatePayoutTable;
  commission_entry: CommissionEntryTable;
  // alerts
  operator_notice: OperatorNoticeTable;
  // cart
  cart: CartTable;
  cart_line: CartLineTable;
  // catalog
  product: ProductTable;
  product_text: ProductTextTable;
  product_media: ProductMediaTable;
  product_option: ProductOptionTable;
  product_option_value: ProductOptionValueTable;
  variant: VariantTable;
  variant_option_value: VariantOptionValueTable;
  variant_component: VariantComponentTable;
  category: CategoryTable;
  category_text: CategoryTextTable;
  product_category: ProductCategoryTable;
  manufacturer: ManufacturerTable;
  product_safety: ProductSafetyTable;
  approved_claim: ApprovedClaimTable;
  // customers
  customer: CustomerTable;
  customer_address: CustomerAddressTable;
  // disputes
  payment_dispute: PaymentDisputeTable;
  // emails
  email_text: EmailTextTable;
  email_log: EmailLogTable;
  // events
  event_outbox: EventOutboxTable;
  event_delivery: EventDeliveryTable;
  browsing_event: BrowsingEventTable;
  // invoices
  invoice: InvoiceTable;
  invoice_series: InvoiceSeriesTable;
  invoice_vat_line: InvoiceVatLineTable;
  // media
  media_file: MediaFileTable;
  media_text: MediaTextTable;
  // orders
  order: OrderTable;
  order_address: OrderAddressTable;
  order_line: OrderLineTable;
  order_shipping: OrderShippingTable;
  order_discount: OrderDiscountTable;
  order_change: OrderChangeTable;
  order_change_line: OrderChangeLineTable;
  return: ReturnTable;
  return_line: ReturnLineTable;
  withdrawal_statement: WithdrawalStatementTable;
  withdrawal_statement_line: WithdrawalStatementLineTable;
  // pages
  page: PageTable;
  page_text: PageTextTable;
  page_media: PageMediaTable;
  // payments
  payment: PaymentTable;
  payment_customer: PaymentCustomerTable;
  refund: RefundTable;
  // prices
  variant_price: VariantPriceTable;
  price_list: PriceListTable;
  price_list_price: PriceListPriceTable;
  price_change: PriceChangeTable;
  // privacy
  consent_record: ConsentRecordTable;
  privacy_request: PrivacyRequestTable;
  // promotions
  promotion: PromotionTable;
  promotion_target: PromotionTargetTable;
  promotion_code: PromotionCodeTable;
  // reporting
  ad_spend_day: AdSpendDayTable;
  pnl_day_note: PnlDayNoteTable;
  // reviews
  review: ReviewTable;
  review_photo: ReviewPhotoTable;
  review_invite: ReviewInviteTable;
  // search
  search_entry: SearchEntryTable;
  // settings
  store_setting: StoreSettingTable;
  store_module: StoreModuleTable;
  // shop
  shop_text: ShopTextTable;
  shop_picture: ShopPictureTable;
  // stock
  stock_location: StockLocationTable;
  stock_level: StockLevelTable;
  stock_reservation: StockReservationTable;
  // subscriptions
  subscription: SubscriptionTable;
  subscription_renewal: SubscriptionRenewalTable;
  // supply
  supplier: SupplierTable;
  supplier_product: SupplierProductTable;
  shipping_method: ShippingMethodTable;
  shipping_rate: ShippingRateTable;
  supplier_order: SupplierOrderTable;
  supplier_order_line: SupplierOrderLineTable;
  order_stage_event: OrderStageEventTable;
  shipment: ShipmentTable;
  shipment_line: ShipmentLineTable;
  // webhooks
  webhook_endpoint: WebhookEndpointTable;
  inbound_webhook: InboundWebhookTable;
}
