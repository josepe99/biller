import { readFileSync } from 'node:fs'
import path from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { expect } from 'vitest'

const schema = JSON.parse(readFileSync(path.resolve(__dirname, '../../sync-protocol/schemas/sync.schema.json'), 'utf8'))
const ajv = new Ajv2020({ allErrors: true, strict: true })
addFormats(ajv)
ajv.addSchema(schema)

/** Asserts that `value` is a valid instance of `#/$defs/<name>` of the shared sync schema. */
export function expectValid(name: string, value: unknown) {
  const validate = ajv.getSchema(`${schema.$id}#/$defs/${name}`)
  if (!validate) throw new Error(`schema ${name} not found`)
  const ok = validate(value)
  expect(ok, `${name} does not match the sync schema: ${JSON.stringify(validate.errors, null, 1)}`).toBe(true)
}
