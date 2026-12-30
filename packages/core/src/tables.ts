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
  FulfilmentEventTable,
  FulfilmentTable,
  OrderAddressTable,
  OrderChangeLineTable,
  OrderChangeTable,
  OrderDiscountTable,
  OrderLineTable,
  OrderShippingTable,
  OrderTable,
  WithdrawalStatementLineTable,
  WithdrawalStatementTable,
} from "./orders/tables.js";
import type { PageMediaTable, PageTable, PageTextTable } from "./pages/tables.js";
import type { PaymentCustomerTable, PaymentTable, RefundTable } from "./payments/tables.js";
import type {
  PriceChangeTable,
  PriceRuleTable,
  PriceListPriceTable,
  PriceListTable,
  VariantPriceTable,
} from "./prices/tables.js";
import type { ConsentRecordTable, PrivacyRequestTable } from "./privacy/tables.js";
import type { SearchEntryTable } from "./search/tables.js";
import type { StoreModuleTable, StoreSettingTable } from "./settings/tables.js";
import type { ShopPictureTable, ShopTextTable } from "./shop/tables.js";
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
  fulfilment: FulfilmentTable;
  fulfilment_event: FulfilmentEventTable;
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
  price_rule: PriceRuleTable;
  // privacy
  consent_record: ConsentRecordTable;
  privacy_request: PrivacyRequestTable;
  // search
  search_entry: SearchEntryTable;
  // settings
  store_setting: StoreSettingTable;
  store_module: StoreModuleTable;
  // shop
  shop_text: ShopTextTable;
  shop_picture: ShopPictureTable;
  // webhooks
  webhook_endpoint: WebhookEndpointTable;
  inbound_webhook: InboundWebhookTable;
}
