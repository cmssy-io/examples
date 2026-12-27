/* eslint-disable */
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
export type FormActionType =
  | 'contact'
  | 'custom';

export type FormFieldType =
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'email'
  | 'file'
  | 'hidden'
  | 'multiselect'
  | 'number'
  | 'password'
  | 'phone'
  | 'radio'
  | 'select'
  | 'text'
  | 'textarea'
  | 'url';

export type OrderDeliveryStatus =
  | 'delivered'
  | 'exception'
  | 'in_transit'
  | 'none'
  | 'partially_delivered';

export type OrderFieldType =
  | 'boolean'
  | 'date'
  | 'email'
  | 'number'
  | 'phone'
  | 'select'
  | 'text'
  | 'url';

export type OrderState =
  | 'canceled'
  | 'closed'
  | 'open';

export type PriceDisplayMode =
  | 'gross'
  | 'net';

/** Whose list it is: the customer's (MEMBER), their company's or the sales channel's. */
export type PriceListSource =
  | 'CHANNEL'
  | 'COMPANY'
  | 'MEMBER';

/** A product, or one variant of it, to price for the signed-in member. */
export type PriceQueryItem = {
  recordId: string | number;
  /** The variant's id as the delivery ProductVariant.id returns it. Leave it out on a variant product to get its lowest and highest price. */
  variantKey?: string | null | undefined;
};

export type PriceSource =
  | 'catalogue'
  | 'price_list_entry'
  | 'price_list_percent';

export type ShipmentStatus =
  | 'canceled'
  | 'delivered'
  | 'exception'
  | 'in_transit'
  | 'label_purchased'
  | 'out_for_delivery'
  | 'pending'
  | 'returned_to_sender';

/** Postal address for the order, frozen on the order at checkout (CMS-913). */
export type ShippingAddressInput = {
  city: string;
  company?: string | null | undefined;
  /** ISO 3166-1 alpha-2 country code */
  country: string;
  line1: string;
  line2?: string | null | undefined;
  name: string;
  phone?: string | null | undefined;
  postalCode: string;
  region?: string | null | undefined;
  vatId?: string | null | undefined;
};

export type SubmitFormInput = {
  data: unknown;
  website?: string | null | undefined;
};

export type TaxTreatmentKind =
  | 'exempt'
  | 'export'
  | 'reverse_charge'
  | 'standard';

export type PublicSiteConfigQueryVariables = Exact<{
  workspaceSlug: string;
}>;


export type PublicSiteConfigQuery = { public: { siteConfig: { id: string, workspaceId: string, siteName: unknown, defaultLanguage: string, enabledLanguages: Array<string>, enabledFeatures: Array<string>, notFoundPageId: string | null, previewUrl: string | null, branding: { brandName: string | null, logoUrl: string | null, logoDarkUrl: string | null, faviconUrl: string | null, ogImageUrl: string | null } | null } | null } };

export type PublicPageQueryVariables = Exact<{
  workspaceSlug: string;
  slug: string;
  previewSecret?: string | null | undefined;
}>;


export type PublicPageQuery = { public: { page: { get: { id: string, slug: string, pageType: string, blocks: Array<{ id: string, type: string, content: unknown, style: unknown, advanced: unknown }>, publishedBlocks: Array<{ id: string, type: string, content: unknown, style: unknown, advanced: unknown }> } | null } } };

export type PublicPageByIdQueryVariables = Exact<{
  workspaceSlug: string;
  pageId: string | number;
}>;


export type PublicPageByIdQuery = { public: { page: { getById: { id: string, slug: string, pageType: string, publishedBlocks: Array<{ id: string, type: string, content: unknown, style: unknown, advanced: unknown }> } | null } } };

export type PublicPageSummariesQueryVariables = Exact<{
  workspaceSlug: string;
  limit?: number | null | undefined;
  offset?: number | null | undefined;
  after?: string | null | undefined;
  includeTotal: boolean;
}>;


export type PublicPageSummariesQuery = { public: { page: { listPage: { total?: number, hasMore: boolean, nextCursor: string | null, items: Array<{ id: string, slug: string, updatedAt: string, publishedAt: string | null, order: number }> } } } };

export type PublicPageMetaQueryVariables = Exact<{
  workspaceSlug: string;
  slug: string;
}>;


export type PublicPageMetaQuery = { public: { page: { get: { id: string, seoTitle: unknown, seoDescription: unknown, seoKeywords: Array<string>, displayName: unknown } | null } } };

export type PublicPageLayoutsQueryVariables = Exact<{
  workspaceSlug: string;
  pageSlug: string;
  previewSecret?: string | null | undefined;
}>;


export type PublicPageLayoutsQuery = { public: { page: { layouts: Array<{ region: string, settings: unknown, blocks: Array<{ id: string, type: string, content: unknown, style: unknown, advanced: unknown, order: number, isActive: boolean }> }> } } };

export type PublicPageLayoutKeyQueryVariables = Exact<{
  workspaceSlug: string;
  pageSlug: string;
}>;


export type PublicPageLayoutKeyQuery = { public: { page: { layoutKey: string | null } } };

export type PublicPageLayoutsByKeyQueryVariables = Exact<{
  workspaceSlug: string;
  layoutKey: string;
}>;


export type PublicPageLayoutsByKeyQuery = { public: { page: { layoutsByKey: Array<{ region: string, settings: unknown, blocks: Array<{ id: string, type: string, content: unknown, style: unknown, advanced: unknown, order: number, isActive: boolean }> }> } } };

export type PublicModelRecordsQueryVariables = Exact<{
  workspaceId: string;
  modelSlug: string;
  filter?: unknown;
  sort?: string | null | undefined;
  locale?: string | null | undefined;
  limit?: number | null | undefined;
  offset?: number | null | undefined;
  after?: string | null | undefined;
  populate?: Array<string> | string | null | undefined;
  previewSecret?: string | null | undefined;
}>;


export type PublicModelRecordsQuery = { public: { model: { records: { total: number, hasMore: boolean, nextCursor: string | null, items: Array<{ id: string, modelId: string, data: unknown, status: string | null, createdAt: string, updatedAt: string }> } } } };

export type PublicRecordsByIdsQueryVariables = Exact<{
  workspaceId: string;
  ids: Array<string> | string;
  locale?: string | null | undefined;
  previewSecret?: string | null | undefined;
}>;


export type PublicRecordsByIdsQuery = { public: { model: { recordsByIds: Array<{ id: string, modelId: string, data: unknown, status: string | null, createdAt: string, updatedAt: string }> } } };

export type PublicFormQueryVariables = Exact<{
  formId: string | number;
}>;


export type PublicFormQuery = { public: { form: { get: { id: string, name: string, slug: string, description: string | null, fields: Array<{ id: string, name: string, fieldType: FormFieldType, label: unknown, placeholder: unknown, helpText: unknown, defaultValue: string | null, width: string, order: number, showWhen: unknown, requiredWhen: unknown, options: Array<{ value: string, label: unknown, disabled: boolean }>, validation: { required: boolean, minLength: number | null, maxLength: number | null, minValue: number | null, maxValue: number | null, pattern: string | null, customMessage: string | null } }>, settings: { actionType: FormActionType, submitButtonLabel: unknown, successMessage: unknown, errorMessage: unknown, redirectUrl: string | null, requireLogin: boolean } } | null } } };

export type SubmitFormMutationVariables = Exact<{
  formId: string | number;
  input: SubmitFormInput;
}>;


export type SubmitFormMutation = { public: { form: { submit: { success: boolean, message: string, submissionId: string | null, redirectUrl: string | null, fieldErrors: Array<{ fieldId: string, name: string, code: string, message: string }> } } } };

export type BuyerPricesQueryVariables = Exact<{
  workspaceId: string | number;
  items: Array<PriceQueryItem> | PriceQueryItem;
  channel?: string | null | undefined;
  previewSecret?: string | null | undefined;
}>;


export type BuyerPricesQuery = { account: { prices: Array<{ recordId: string, variantKey: string | null, currency: string, price: number, priceMax: number | null, listed: boolean, basePrice: number, source: PriceSource, listSource: PriceListSource | null, minQuantity: number, maxQuantity: number, increment: number, displayMode: PriceDisplayMode, taxRate: number, taxTreatmentKind: TaxTreatmentKind, tiers: Array<{ minQty: number, price: number }>, priceAmount: { net: number, tax: number, gross: number }, priceMaxAmount: { net: number, tax: number, gross: number } | null, basePriceAmount: { net: number, tax: number, gross: number } }> } };

export type AddToCartMutationVariables = Exact<{
  recordId: string | number;
  quantity: number;
  variantSelections?: unknown;
}>;


export type AddToCartMutation = { cart: { addItem: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type ApplyDiscountMutationVariables = Exact<{
  code: string;
}>;


export type ApplyDiscountMutation = { cart: { applyDiscount: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type CheckoutMutationVariables = Exact<{
  customerEmail: string;
  poNumber?: string | null | undefined;
  customerNote?: string | null | undefined;
  customFields?: unknown;
  shippingAddress?: ShippingAddressInput | null | undefined;
  expectedTotal: number;
}>;


export type CheckoutMutation = { cart: { checkout: { id: string, orderNumber: number | null, state: OrderState, subtotal: number, discount: number, tax: number, total: number, currency: string, customerEmail: string, accessToken: string | null, poNumber: string | null, customerNote: string | null, customFields: unknown, shippingTotal: number, pricesIncludeTax: boolean, appliedDiscount: { code: string, type: string, value: number, amount: number } | null, shippingMethod: { id: string, label: string, price: number } | null, shippingAddress: { name: string, company: string | null, line1: string, line2: string | null, postalCode: string, city: string, region: string | null, country: string, phone: string | null, vatId: string | null } | null, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, items: Array<{ name: string, sku: string | null, quantity: number, price: number, listPrice: number | null, tierMinQty: number | null, currency: string, taxRate: number, taxAmount: number }> } } };

export type ClearCartMutationVariables = Exact<{ [key: string]: never; }>;


export type ClearCartMutation = { cart: { clear: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type RemoveCartItemMutationVariables = Exact<{
  itemId: string | number;
}>;


export type RemoveCartItemMutation = { cart: { removeItem: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type RemoveDiscountMutationVariables = Exact<{ [key: string]: never; }>;


export type RemoveDiscountMutation = { cart: { removeDiscount: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type SetShippingAddressMutationVariables = Exact<{
  shippingAddress?: ShippingAddressInput | null | undefined;
}>;


export type SetShippingAddressMutation = { cart: { setShippingAddress: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type SetShippingMethodMutationVariables = Exact<{
  shippingMethodId?: string | null | undefined;
}>;


export type SetShippingMethodMutation = { cart: { setShippingMethod: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type UpdateCartItemMutationVariables = Exact<{
  itemId: string | number;
  quantity: number;
}>;


export type UpdateCartItemMutation = { cart: { updateItem: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type CartProductNamesQueryVariables = Exact<{
  ids: Array<string> | string;
  locale: string;
}>;


export type CartProductNamesQuery = { public: { model: { recordsByIds: Array<{ id: string, data: unknown }> } } };

export type CartQueryVariables = Exact<{ [key: string]: never; }>;


export type CartQuery = { cart: { get: { id: string, status: string, itemCount: number, userId: string | null, subtotal: number, currency: string | null, discountedTotal: number, tax: number, totalGross: number, pricesIncludeTax: boolean, shippingTotal: number, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number, etaLabel: string | null } | null, availableShippingMethods: Array<{ id: string, label: string, price: number, etaLabel: string | null }>, appliedDiscount: { code: string, type: string, value: number, computedAmount: number } | null, items: Array<{ id: string, recordId: string, quantity: number, variantSelections: unknown, unitPrice: number, currentPrice: number | null, priceMismatch: boolean, snapshot: { name: string, price: number, currency: string, imageUrl: string | null, sku: string | null, tiers: Array<{ minQty: number, price: number }> } }> } } };

export type PublicOrderQueryVariables = Exact<{
  orderId: string | number;
  accessToken: string;
}>;


export type PublicOrderQuery = { public: { order: { byToken: { id: string, orderNumber: number | null, state: OrderState, paymentStatus: string, fulfillmentStatus: string, deliveryStatus: OrderDeliveryStatus, subtotal: number, discount: number, tax: number, total: number, pricesIncludeTax: boolean, currency: string, customerEmail: string, poNumber: string | null, customerNote: string | null, customFields: unknown, shippingTotal: number, amountPaid: number, balanceDue: number, refundedAmount: number, invoiceNumber: string | null, invoiceUrl: string | null, paidAt: string | null, fulfilledAt: string | null, createdAt: string, appliedDiscount: { code: string, type: string, value: number, amount: number } | null, taxSummary: Array<{ rateId: string | null, name: string | null, rate: number, base: number, amount: number }>, shippingMethod: { id: string, label: string, price: number } | null, shippingAddress: { name: string, company: string | null, line1: string, line2: string | null, postalCode: string, city: string, region: string | null, country: string, phone: string | null, vatId: string | null } | null, shipments: Array<{ carrier: string | null, trackingNumber: string | null, trackingUrl: string | null, status: ShipmentStatus, updatedAt: string }>, items: Array<{ name: string, price: number, listPrice: number | null, tierMinQty: number | null, currency: string, quantity: number, sku: string | null, taxRate: number, taxAmount: number }> } } } };

export type PublicPagesByTypeQueryVariables = Exact<{
  parentSlug?: string | null | undefined;
  limit?: number | null | undefined;
  offset?: number | null | undefined;
  locale?: string | null | undefined;
}>;


export type PublicPagesByTypeQuery = { public: { page: { byType: { hasMore: boolean, items: Array<{ id: string, slug: string, fullSlug: string, publishedAt: string | null, displayName: unknown, seoTitle: unknown, seoDescription: unknown }> } } } };

export type ProductRolesQueryVariables = Exact<{ [key: string]: never; }>;


export type ProductRolesQuery = { public: { model: { definitions: Array<{ slug: string, productRoles: { taxRate: string } | null }> } } };

export type ProductVariantPageQueryVariables = Exact<{
  modelSlug: string;
  filter?: unknown;
  locale?: string | null | undefined;
  offset: number;
}>;


export type ProductVariantPageQuery = { public: { model: { records: { items: Array<{ id: string, variantCount: number, available: number | null, variantPriceRange: { min: number } | null, v0: Array<{ id: string, sku: string | null, price: number }>, v1: Array<{ id: string, sku: string | null, price: number }>, v2: Array<{ id: string, sku: string | null, price: number }>, v3: Array<{ id: string, sku: string | null, price: number }>, v4: Array<{ id: string, sku: string | null, price: number }>, v5: Array<{ id: string, sku: string | null, price: number }>, v6: Array<{ id: string, sku: string | null, price: number }>, v7: Array<{ id: string, sku: string | null, price: number }>, v8: Array<{ id: string, sku: string | null, price: number }>, v9: Array<{ id: string, sku: string | null, price: number }>, page: Array<{ id: string, sku: string | null, price: number, inventory: number | null, tiers: Array<{ minQty: number, price: number }>, selectedOptions: Array<{ name: string, value: string }> }> }> } } } };

export type ProductQueryVariables = Exact<{
  modelSlug: string;
  filter?: unknown;
  locale?: string | null | undefined;
}>;


export type ProductQuery = { public: { model: { records: { items: Array<{ id: string, data: unknown, variantCount: number, available: number | null, priceTiers: Array<{ minQty: number, price: number }>, variantPriceRange: { min: number } | null, variants: Array<{ id: string, sku: string | null, price: number, inventory: number | null, tiers: Array<{ minQty: number, price: number }>, selectedOptions: Array<{ name: string, value: string }> }> }> } } } };

export type ShopSettingsQueryVariables = Exact<{
  workspaceSlug: string;
}>;


export type ShopSettingsQuery = { public: { siteConfig: { id: string, lowStockThreshold: number, publicCart: { defaultCurrency: string, defaultTaxRateId: string | null, taxRates: Array<{ id: string, rate: number }>, shippingMethods: Array<{ enabled: boolean, countries: Array<string> }>, orderFields: Array<{ key: string, label: unknown, type: OrderFieldType, required: boolean, customerCanSet: boolean, description: unknown, minLength: number | null, maxLength: number | null, minValue: number | null, maxValue: number | null, pattern: string | null, options: Array<{ value: string, label: unknown }> }> } | null } | null } };

export class TypedDocumentString<TResult, TVariables>
  extends String
  implements DocumentTypeDecoration<TResult, TVariables>
{
  __apiType?: NonNullable<DocumentTypeDecoration<TResult, TVariables>['__apiType']>;
  private value: string;
  public __meta__?: Record<string, any> | undefined;

  constructor(value: string, __meta__?: Record<string, any> | undefined) {
    super(value);
    this.value = value;
    this.__meta__ = __meta__;
  }

  override toString(): string & DocumentTypeDecoration<TResult, TVariables> {
    return this.value;
  }
}

export const PublicSiteConfigDocument = new TypedDocumentString(`
    query PublicSiteConfig($workspaceSlug: String!) {
  public {
    siteConfig(workspaceSlug: $workspaceSlug) {
      id
      workspaceId
      siteName
      defaultLanguage
      enabledLanguages
      enabledFeatures
      notFoundPageId
      previewUrl
      branding {
        brandName
        logoUrl
        logoDarkUrl
        faviconUrl
        ogImageUrl
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicSiteConfigQuery, PublicSiteConfigQueryVariables>;
export const PublicPageDocument = new TypedDocumentString(`
    query PublicPage($workspaceSlug: String!, $slug: String!, $previewSecret: String) {
  public {
    page {
      get(workspaceSlug: $workspaceSlug, slug: $slug, previewSecret: $previewSecret) {
        id
        slug
        pageType
        blocks {
          id
          type
          content
          style
          advanced
        }
        publishedBlocks {
          id
          type
          content
          style
          advanced
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicPageQuery, PublicPageQueryVariables>;
export const PublicPageByIdDocument = new TypedDocumentString(`
    query PublicPageById($workspaceSlug: String!, $pageId: ID!) {
  public {
    page {
      getById(workspaceSlug: $workspaceSlug, pageId: $pageId) {
        id
        slug
        pageType
        publishedBlocks {
          id
          type
          content
          style
          advanced
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicPageByIdQuery, PublicPageByIdQueryVariables>;
export const PublicPageSummariesDocument = new TypedDocumentString(`
    query PublicPageSummaries($workspaceSlug: String!, $limit: Int, $offset: Int, $after: String, $includeTotal: Boolean!) {
  public {
    page {
      listPage(
        workspaceSlug: $workspaceSlug
        limit: $limit
        offset: $offset
        after: $after
      ) {
        items {
          id
          slug
          updatedAt
          publishedAt
          order
        }
        total @include(if: $includeTotal)
        hasMore
        nextCursor
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicPageSummariesQuery, PublicPageSummariesQueryVariables>;
export const PublicPageMetaDocument = new TypedDocumentString(`
    query PublicPageMeta($workspaceSlug: String!, $slug: String!) {
  public {
    page {
      get(workspaceSlug: $workspaceSlug, slug: $slug) {
        id
        seoTitle
        seoDescription
        seoKeywords
        displayName
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicPageMetaQuery, PublicPageMetaQueryVariables>;
export const PublicPageLayoutsDocument = new TypedDocumentString(`
    query PublicPageLayouts($workspaceSlug: String!, $pageSlug: String!, $previewSecret: String) {
  public {
    page {
      layouts(
        workspaceSlug: $workspaceSlug
        pageSlug: $pageSlug
        previewSecret: $previewSecret
      ) {
        region
        blocks {
          id
          type
          content
          style
          advanced
          order
          isActive
        }
        settings
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicPageLayoutsQuery, PublicPageLayoutsQueryVariables>;
export const PublicPageLayoutKeyDocument = new TypedDocumentString(`
    query PublicPageLayoutKey($workspaceSlug: String!, $pageSlug: String!) {
  public {
    page {
      layoutKey(workspaceSlug: $workspaceSlug, pageSlug: $pageSlug)
    }
  }
}
    `) as unknown as TypedDocumentString<PublicPageLayoutKeyQuery, PublicPageLayoutKeyQueryVariables>;
export const PublicPageLayoutsByKeyDocument = new TypedDocumentString(`
    query PublicPageLayoutsByKey($workspaceSlug: String!, $layoutKey: String!) {
  public {
    page {
      layoutsByKey(workspaceSlug: $workspaceSlug, layoutKey: $layoutKey) {
        region
        blocks {
          id
          type
          content
          style
          advanced
          order
          isActive
        }
        settings
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicPageLayoutsByKeyQuery, PublicPageLayoutsByKeyQueryVariables>;
export const PublicModelRecordsDocument = new TypedDocumentString(`
    query PublicModelRecords($workspaceId: String!, $modelSlug: String!, $filter: JSON, $sort: String, $locale: String, $limit: Int, $offset: Int, $after: String, $populate: [String!], $previewSecret: String) {
  public {
    model {
      records(
        workspaceId: $workspaceId
        modelSlug: $modelSlug
        filter: $filter
        sort: $sort
        locale: $locale
        limit: $limit
        offset: $offset
        after: $after
        populate: $populate
        previewSecret: $previewSecret
      ) {
        items {
          id
          modelId
          data
          status
          createdAt
          updatedAt
        }
        total
        hasMore
        nextCursor
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicModelRecordsQuery, PublicModelRecordsQueryVariables>;
export const PublicRecordsByIdsDocument = new TypedDocumentString(`
    query PublicRecordsByIds($workspaceId: String!, $ids: [String!]!, $locale: String, $previewSecret: String) {
  public {
    model {
      recordsByIds(
        workspaceId: $workspaceId
        ids: $ids
        locale: $locale
        previewSecret: $previewSecret
      ) {
        id
        modelId
        data
        status
        createdAt
        updatedAt
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicRecordsByIdsQuery, PublicRecordsByIdsQueryVariables>;
export const PublicFormDocument = new TypedDocumentString(`
    query PublicForm($formId: ID!) {
  public {
    form {
      get(formId: $formId) {
        id
        name
        slug
        description
        fields {
          id
          name
          fieldType
          label
          placeholder
          helpText
          defaultValue
          width
          order
          showWhen
          requiredWhen
          options {
            value
            label
            disabled
          }
          validation {
            required
            minLength
            maxLength
            minValue
            maxValue
            pattern
            customMessage
          }
        }
        settings {
          actionType
          submitButtonLabel
          successMessage
          errorMessage
          redirectUrl
          requireLogin
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicFormQuery, PublicFormQueryVariables>;
export const SubmitFormDocument = new TypedDocumentString(`
    mutation SubmitForm($formId: ID!, $input: SubmitFormInput!) {
  public {
    form {
      submit(formId: $formId, input: $input) {
        success
        message
        submissionId
        redirectUrl
        fieldErrors {
          fieldId
          name
          code
          message
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<SubmitFormMutation, SubmitFormMutationVariables>;
export const BuyerPricesDocument = new TypedDocumentString(`
    query BuyerPrices($workspaceId: ID!, $items: [PriceQueryItem!]!, $channel: String, $previewSecret: String) {
  account {
    prices(
      workspaceId: $workspaceId
      items: $items
      channel: $channel
      previewSecret: $previewSecret
    ) {
      recordId
      variantKey
      currency
      price
      priceMax
      listed
      basePrice
      source
      listSource
      minQuantity
      maxQuantity
      increment
      tiers {
        minQty
        price
      }
      displayMode
      taxRate
      taxTreatmentKind
      priceAmount {
        net
        tax
        gross
      }
      priceMaxAmount {
        net
        tax
        gross
      }
      basePriceAmount {
        net
        tax
        gross
      }
    }
  }
}
    `) as unknown as TypedDocumentString<BuyerPricesQuery, BuyerPricesQueryVariables>;
export const AddToCartDocument = new TypedDocumentString(`
    mutation AddToCart($recordId: ID!, $quantity: Int!, $variantSelections: JSON) {
  cart {
    addItem(
      input: {
        recordId: $recordId
        quantity: $quantity
        variantSelections: $variantSelections
      }
    ) {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<AddToCartMutation, AddToCartMutationVariables>;
export const ApplyDiscountDocument = new TypedDocumentString(`
    mutation ApplyDiscount($code: String!) {
  cart {
    applyDiscount(code: $code) {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<ApplyDiscountMutation, ApplyDiscountMutationVariables>;
export const CheckoutDocument = new TypedDocumentString(`
    mutation Checkout($customerEmail: String!, $poNumber: String, $customerNote: String, $customFields: JSON, $shippingAddress: ShippingAddressInput, $expectedTotal: Int!) {
  cart {
    checkout(
      input: {
        customerEmail: $customerEmail
        poNumber: $poNumber
        customerNote: $customerNote
        customFields: $customFields
        shippingAddress: $shippingAddress
        expectedTotal: $expectedTotal
      }
    ) {
      id
      orderNumber
      state
      subtotal
      discount
      appliedDiscount {
        code
        type
        value
        amount
      }
      tax
      total
      currency
      customerEmail
      accessToken
      poNumber
      customerNote
      customFields
      shippingTotal
      pricesIncludeTax
      shippingMethod {
        id
        label
        price
      }
      shippingAddress {
        name
        company
        line1
        line2
        postalCode
        city
        region
        country
        phone
        vatId
      }
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      items {
        name
        sku
        quantity
        price
        listPrice
        tierMinQty
        currency
        taxRate
        taxAmount
      }
    }
  }
}
    `) as unknown as TypedDocumentString<CheckoutMutation, CheckoutMutationVariables>;
export const ClearCartDocument = new TypedDocumentString(`
    mutation ClearCart {
  cart {
    clear {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<ClearCartMutation, ClearCartMutationVariables>;
export const RemoveCartItemDocument = new TypedDocumentString(`
    mutation RemoveCartItem($itemId: ID!) {
  cart {
    removeItem(itemId: $itemId) {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<RemoveCartItemMutation, RemoveCartItemMutationVariables>;
export const RemoveDiscountDocument = new TypedDocumentString(`
    mutation RemoveDiscount {
  cart {
    removeDiscount {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<RemoveDiscountMutation, RemoveDiscountMutationVariables>;
export const SetShippingAddressDocument = new TypedDocumentString(`
    mutation SetShippingAddress($shippingAddress: ShippingAddressInput) {
  cart {
    setShippingAddress(shippingAddress: $shippingAddress) {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<SetShippingAddressMutation, SetShippingAddressMutationVariables>;
export const SetShippingMethodDocument = new TypedDocumentString(`
    mutation SetShippingMethod($shippingMethodId: String) {
  cart {
    setShippingMethod(shippingMethodId: $shippingMethodId) {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<SetShippingMethodMutation, SetShippingMethodMutationVariables>;
export const UpdateCartItemDocument = new TypedDocumentString(`
    mutation UpdateCartItem($itemId: ID!, $quantity: Int!) {
  cart {
    updateItem(input: { itemId: $itemId, quantity: $quantity }) {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<UpdateCartItemMutation, UpdateCartItemMutationVariables>;
export const CartProductNamesDocument = new TypedDocumentString(`
    query CartProductNames($ids: [String!]!, $locale: String!) {
  public {
    model {
      recordsByIds(ids: $ids, locale: $locale) {
        id
        data
      }
    }
  }
}
    `) as unknown as TypedDocumentString<CartProductNamesQuery, CartProductNamesQueryVariables>;
export const CartDocument = new TypedDocumentString(`
    query Cart {
  cart {
    get {
      id
      status
      itemCount
      userId
      subtotal
      currency
      discountedTotal
      tax
      totalGross
      pricesIncludeTax
      shippingTotal
      taxSummary {
        rateId
        name
        rate
        base
        amount
      }
      shippingMethod {
        id
        label
        price
        etaLabel
      }
      availableShippingMethods {
        id
        label
        price
        etaLabel
      }
      appliedDiscount {
        code
        type
        value
        computedAmount
      }
      items {
        id
        recordId
        quantity
        variantSelections
        unitPrice
        currentPrice
        priceMismatch
        snapshot {
          name
          price
          currency
          imageUrl
          sku
          tiers {
            minQty
            price
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<CartQuery, CartQueryVariables>;
export const PublicOrderDocument = new TypedDocumentString(`
    query PublicOrder($orderId: ID!, $accessToken: String!) {
  public {
    order {
      byToken(orderId: $orderId, accessToken: $accessToken) {
        id
        orderNumber
        state
        paymentStatus
        fulfillmentStatus
        deliveryStatus
        subtotal
        discount
        appliedDiscount {
          code
          type
          value
          amount
        }
        tax
        total
        pricesIncludeTax
        taxSummary {
          rateId
          name
          rate
          base
          amount
        }
        currency
        customerEmail
        poNumber
        customerNote
        customFields
        shippingTotal
        shippingMethod {
          id
          label
          price
        }
        shippingAddress {
          name
          company
          line1
          line2
          postalCode
          city
          region
          country
          phone
          vatId
        }
        amountPaid
        balanceDue
        refundedAmount
        shipments {
          carrier
          trackingNumber
          trackingUrl
          status
          updatedAt
        }
        invoiceNumber
        invoiceUrl
        paidAt
        fulfilledAt
        createdAt
        items {
          name
          price
          listPrice
          tierMinQty
          currency
          quantity
          sku
          taxRate
          taxAmount
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicOrderQuery, PublicOrderQueryVariables>;
export const PublicPagesByTypeDocument = new TypedDocumentString(`
    query PublicPagesByType($parentSlug: String, $limit: Int, $offset: Int, $locale: String) {
  public {
    page {
      byType(parentSlug: $parentSlug, limit: $limit, offset: $offset, locale: $locale) {
        items {
          id
          slug
          fullSlug
          publishedAt
          displayName
          seoTitle
          seoDescription
        }
        hasMore
      }
    }
  }
}
    `) as unknown as TypedDocumentString<PublicPagesByTypeQuery, PublicPagesByTypeQueryVariables>;
export const ProductRolesDocument = new TypedDocumentString(`
    query ProductRoles {
  public {
    model {
      definitions {
        slug
        productRoles {
          taxRate
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<ProductRolesQuery, ProductRolesQueryVariables>;
export const ProductVariantPageDocument = new TypedDocumentString(`
    query ProductVariantPage($modelSlug: String!, $filter: JSON, $locale: String, $offset: Int!) {
  public {
    model {
      records(modelSlug: $modelSlug, filter: $filter, locale: $locale, limit: 1) {
        items {
          id
          variantCount
          available
          variantPriceRange {
            min
          }
          v0: variants(offset: 0) {
            id
            sku
            price
          }
          v1: variants(offset: 50) {
            id
            sku
            price
          }
          v2: variants(offset: 100) {
            id
            sku
            price
          }
          v3: variants(offset: 150) {
            id
            sku
            price
          }
          v4: variants(offset: 200) {
            id
            sku
            price
          }
          v5: variants(offset: 250) {
            id
            sku
            price
          }
          v6: variants(offset: 300) {
            id
            sku
            price
          }
          v7: variants(offset: 350) {
            id
            sku
            price
          }
          v8: variants(offset: 400) {
            id
            sku
            price
          }
          v9: variants(offset: 450) {
            id
            sku
            price
          }
          page: variants(offset: $offset) {
            id
            sku
            price
            inventory
            tiers {
              minQty
              price
            }
            selectedOptions {
              name
              value
            }
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<ProductVariantPageQuery, ProductVariantPageQueryVariables>;
export const ProductDocument = new TypedDocumentString(`
    query Product($modelSlug: String!, $filter: JSON, $locale: String) {
  public {
    model {
      records(modelSlug: $modelSlug, filter: $filter, locale: $locale, limit: 1) {
        items {
          id
          data
          priceTiers {
            minQty
            price
          }
          variantCount
          variantPriceRange {
            min
          }
          available
          variants {
            id
            sku
            price
            inventory
            tiers {
              minQty
              price
            }
            selectedOptions {
              name
              value
            }
          }
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<ProductQuery, ProductQueryVariables>;
export const ShopSettingsDocument = new TypedDocumentString(`
    query ShopSettings($workspaceSlug: String!) {
  public {
    siteConfig(workspaceSlug: $workspaceSlug) {
      id
      lowStockThreshold
      publicCart {
        defaultCurrency
        defaultTaxRateId
        taxRates {
          id
          rate
        }
        shippingMethods {
          enabled
          countries
        }
        orderFields {
          key
          label
          type
          required
          customerCanSet
          description
          options {
            value
            label
          }
          minLength
          maxLength
          minValue
          maxValue
          pattern
        }
      }
    }
  }
}
    `) as unknown as TypedDocumentString<ShopSettingsQuery, ShopSettingsQueryVariables>;