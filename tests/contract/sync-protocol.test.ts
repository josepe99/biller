import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { describe, expect, it } from 'vitest'

/**
 * Contract tests of the sync protocol. The same schema and fixtures are validated by the Rust edge
 * tests (edge-sync), so both sides agree byte for byte on what a valid message is.
 */
const dir = path.resolve(__dirname, '../../sync-protocol')
const schema = JSON.parse(readFileSync(path.join(dir, 'schemas/sync.schema.json'), 'utf8'))

const ajv = new Ajv2020({ allErrors: true, strict: true })
addFormats(ajv)
ajv.addSchema(schema)

const validatorFor = (name: string) => {
  const validate = ajv.getSchema(`${schema.$id}#/$defs/${name}`)
  if (!validate) throw new Error(`schema ${name} not found in sync.schema.json`)
  return validate
}

interface Case {
  name: string
  schema: string
  why?: string
  value?: unknown
  generate?: { repeat: number; of: unknown; into: string }
}

const load = (file: string): Case[] => JSON.parse(readFileSync(path.join(dir, 'fixtures', file), 'utf8')).cases
const valueOf = (c: Case) => (c.generate ? { [c.generate.into]: Array(c.generate.repeat).fill(c.generate.of) } : c.value)

const validFiles = readdirSync(path.join(dir, 'fixtures')).filter((f) => f.startsWith('valid') && f.endsWith('.json'))
const valid = validFiles.flatMap(load)
const invalid = load('invalid.json')

describe('sync protocol schema', () => {
  it('compiles in strict mode', () => {
    expect(Object.keys(schema.$defs).length).toBeGreaterThan(30)
  })

  describe('valid fixtures', () => {
    it.each(valid.map((c) => [c.name, c] as const))('%s', (_name, c) => {
      const validate = validatorFor(c.schema)
      const ok = validate(valueOf(c))
      expect(ok, JSON.stringify(validate.errors, null, 1)).toBe(true)
    })
  })

  describe('invalid fixtures are rejected', () => {
    it.each(invalid.map((c) => [c.name, c] as const))('%s', (_name, c) => {
      expect(c.why, 'every invalid case documents the rule it protects').toBeTruthy()
      expect(validatorFor(c.schema)(valueOf(c))).toBe(false)
    })
  })

  describe('coverage of the contract', () => {
    it('has a valid example of every pull entity', () => {
      const entities = new Set(valid.filter((c) => c.schema === 'PullResponse').map((c) => (c.value as any).entity))
      expect([...schema.$defs.PullEntity.enum].filter((e) => !entities.has(e))).toEqual([])
    })

    it('has a valid example of every command type', () => {
      const types = new Set(
        valid.filter((c) => c.schema === 'PushRequest').flatMap((c) => (c.value as any).commands.map((x: any) => x.type)),
      )
      expect([...schema.$defs.Command.properties.type.enum].filter((t) => !types.has(t))).toEqual([])
    })

    it('has an example of every other message', () => {
      const messages = ['PairRequest', 'PairResponse', 'TimeResponse', 'NumberBlockRequest', 'NumberBlockResponse', 'PushResponse']
      const used = new Set(valid.map((c) => c.schema))
      expect(messages.filter((m) => !used.has(m))).toEqual([])
    })
  })

  it('never lets a secret-looking field ride along on any row definition', () => {
    // password is allowed ONLY on UserRow (the bcrypt hash needed for offline login)
    const withSecrets = Object.entries(schema.$defs as Record<string, any>)
      .filter(([, def]) => def.properties && /password|secret|token|apiKey|privateKey/i.test(Object.keys(def.properties).join(',')))
      .map(([name]) => name)
      .sort()
    expect(withSecrets).toEqual(['PairResponse', 'UserRow']) // PairResponse carries the one-time apiKey
  })
})
