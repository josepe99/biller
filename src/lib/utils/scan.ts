/**
 * Normalize whatever a barcode / QR scan returns into a product code.
 * Supports: plain codes, URLs (?barcode= / ?code= / ?sku= or last path segment) and JSON
 * payloads ({ barcode | code | sku | id }).
 */
export function parseScannedCode(raw: string): string {
  const text = raw.trim()
  if (!text) return ''

  if (text.startsWith('{')) {
    try {
      const data = JSON.parse(text)
      const value = data.barcode ?? data.code ?? data.sku ?? data.id
      if (value !== undefined && value !== null) return String(value).trim()
    } catch {
      /* not JSON, fall through */
    }
  }

  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text)
      const param = ['barcode', 'code', 'sku'].map((k) => url.searchParams.get(k)).find(Boolean)
      if (param) return param.trim()
      const last = url.pathname.split('/').filter(Boolean).pop()
      if (last) return decodeURIComponent(last).trim()
    } catch {
      /* invalid URL, fall through */
    }
  }

  return text
}
