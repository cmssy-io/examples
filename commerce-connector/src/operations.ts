// Every operation the connector sends. `pnpm check:schema` validates them, and
// the examples in the README, against the cmssy schema.
export const ANNOUNCE = /* GraphQL */ `
  mutation Announce($version: String!, $contract: Int!) {
    inventory { announceConnector(version: $version, contract: $contract) { supportedContract } }
  }`;

export const REPORT = /* GraphQL */ `
  mutation Report($input: ReportExternalOperationInput!) {
    order { reportExternalOperation(input: $input) { key status } }
  }`;

export const OPEN = /* GraphQL */ `
  query Open($after: String) {
    order {
      openExternalOperations(first: 50, after: $after) {
        nextCursor
        items {
          orderId poolId qualification
          commands { key action status attemptId epoch expiresAt lines { itemId quantity } }
        }
      }
    }
  }`;

export const RESOLVE = /* GraphQL */ `
  query Resolve($key: ExternalKeyInput!) {
    reference { resolve(key: $key) { status version target { id variantId } } }
  }`;

export const BIND = /* GraphQL */ `
  mutation Bind($key: ExternalKeyInput!, $target: ReferenceTargetInput!) {
    reference { bind(key: $key, target: $target) { status version } }
  }`;

export const STOCK = /* GraphQL */ `
  query Stock($target: StockTargetInput!) {
    inventory { get(target: $target) { owner epoch available sourceVersion stale } }
  }`;

export const SYNC = /* GraphQL */ `
  mutation Sync($target: StockTargetInput!, $available: Int!, $sourceVersion: String!, $asOf: DateTime!, $epoch: Int!) {
    inventory {
      syncAvailability(target: $target, available: $available, sourceVersion: $sourceVersion, asOf: $asOf, epoch: $epoch) {
        available sourceVersion
      }
    }
  }`;

export const CURSOR = /* GraphQL */ `
  query Cursor { changes { cursor } }`;

export const CHANGES = /* GraphQL */ `
  query Changes($after: String!) {
    changes {
      list(after: $after, first: 100) {
        nextCursor
        hasMore
        items { id type action objectId productId variantId version }
      }
    }
  }`;

export const ORDERS = /* GraphQL */ `
  query Orders($after: String) {
    order { list(limit: 50, after: $after) { nextCursor items { id state paymentStatus fulfillmentStatus } } }
  }`;

export const ORDER = /* GraphQL */ `
  query Order($id: ID!) {
    order { get(id: $id) { id state paymentStatus fulfillmentStatus } }
  }`;

export const IMPORT_SALE = /* GraphQL */ `
  mutation ImportSale($document: SaleDocumentInput!, $stock: SaleStockInput!) {
    salesImport { import(document: $document, stock: $stock) { id status orderId blocked } }
  }`;
