/** Minimal XML writer. Keys keep their order, which the SIFEN schema requires. */
export type XmlValue = string | number | XmlNode | XmlNode[] | undefined
export interface XmlNode {
  [tag: string]: XmlValue
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

export const escapeXml = (value: string) => value.replace(/[&<>"]/g, (char) => ENTITIES[char])

/** Amounts take at most 8 decimals in SIFEN. */
export const round8 = (value: number) => Math.round(value * 1e8) / 1e8

function text(value: string | number): string {
  if (typeof value === 'number') return String(round8(value))
  return escapeXml(value.replace(/\s+/g, ' ').trim())
}

export function writeXml(node: XmlNode): string {
  return Object.entries(node)
    .flatMap(([tag, value]) => {
      if (value === undefined) return []
      if (Array.isArray(value)) return value.map((item) => `<${tag}>${writeXml(item)}</${tag}>`)
      const content = typeof value === 'object' ? writeXml(value) : text(value)
      return [`<${tag}>${content}</${tag}>`]
    })
    .join('')
}
