import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { validateXML } from 'xmllint-wasm'

const directory = join(__dirname, '../fixtures/sifen-xsd')
const schema = (fileName: string) => ({
  fileName,
  contents: readFileSync(join(directory, fileName), 'utf8'),
})

/** Validates a signed document against the official DNIT schema. Returns the errors. */
export async function schemaErrors(xml: string): Promise<string[]> {
  const root = 'siRecepDE_v150.xsd'
  const result = await validateXML({
    xml: [{ fileName: 'de.xml', contents: xml }],
    schema: [schema(root)],
    preload: readdirSync(directory)
      .filter((name) => name.endsWith('.xsd') && name !== root)
      .map(schema),
  })
  return result.errors.map((error) => error.message)
}
