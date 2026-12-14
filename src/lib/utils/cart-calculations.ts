// The cart math lives in pos-core so the cloud app, the POS single-page app and the Rust edge server
// share one definition (see pos-core/src/cart-calculations.ts and pos-core/fixtures/cart-vectors.json).
export { calculateItemDetails, calculateCartTotals } from '@biller/pos-core'
