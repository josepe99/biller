/** Error with the HTTP status the sync API answers with. */
export class SyncHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'SyncHttpError'
  }
}

/**
 * Raised while applying ONE command: the command is recorded as REJECTED (with this code) and the
 * rest of the batch continues. Codes are the `RejectionCode` enum of the sync schema.
 */
export class CommandRejected extends Error {
  constructor(
    public readonly code:
      | 'CHECKOUT_NOT_OWNED'
      | 'UNKNOWN_USER'
      | 'UNKNOWN_PRODUCT'
      | 'UNKNOWN_REF'
      | 'NUMBER_OUT_OF_BLOCK'
      | 'NUMBER_CONFLICT'
      | 'TOTALS_MISMATCH'
      | 'PAYMENTS_MISMATCH'
      | 'CASH_REGISTER_CONFLICT'
      | 'DEPENDENCY_REJECTED'
      | 'INVALID_PAYLOAD',
    message: string,
  ) {
    super(message)
    this.name = 'CommandRejected'
  }
}
