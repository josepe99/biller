import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import syncSchema from '@sync-protocol/schemas/sync.schema.json'
import { SyncHttpError } from './errors'

/**
 * Validation of the messages of the sync protocol against the SAME JSON Schema the Rust edge uses
 * (sync-protocol/schemas/sync.schema.json). Anything that does not match is a 400, never processed.
 */
const ajv = new Ajv2020({ allErrors: true, strict: true })
addFormats(ajv)
ajv.addSchema(syncSchema)

export type SyncMessageName =
  | 'PairRequest'
  | 'NumberBlockRequest'
  | 'PushRequest'
  | 'Command'
  | 'CustomerUpsertPayload'
  | 'CashRegisterOpenPayload'
  | 'SaleCompletePayload'
  | 'CashRegisterClosePayload'

export function validateMessage<T>(name: SyncMessageName, value: unknown): T {
  const validate = ajv.getSchema(`${(syncSchema as { $id: string }).$id}#/$defs/${name}`)
  if (!validate) throw new Error(`schema ${name} is missing from sync.schema.json`)
  if (!validate(value)) {
    const detail = (validate.errors ?? [])
      .slice(0, 5)
      .map((e) => `${e.instancePath || '/'} ${e.message}`)
      .join('; ')
    throw new SyncHttpError(400, 'INVALID_PAYLOAD', `Mensaje inválido: ${detail}`)
  }
  return value as T
}

/** Non-throwing variant: the error text, or null when valid. */
export function describeInvalid(name: SyncMessageName, value: unknown): string | null {
  try {
    validateMessage(name, value)
    return null
  } catch (error) {
    return error instanceof SyncHttpError ? error.message : String(error)
  }
}
