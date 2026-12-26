import { createHash } from 'node:crypto'
import { SignedXml } from 'xml-crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { signDocument } from '@/lib/sifen/signature'
import { createTestCertificate } from '../helpers/test-certificate'

const NS = 'http://ekuatia.set.gov.py/sifen/xsd'
const CDC = '01444444017001001001452822017012515873260988'
const unsigned = `<rDE xmlns="${NS}"><dVerFor>150</dVerFor><DE Id="${CDC}"><dDVId>8</dDVId></DE></rDE>`

let credentials: ReturnType<typeof createTestCertificate>
beforeAll(() => {
  credentials = createTestCertificate()
})

const signatureOf = (xml: string) => /<Signature [\s\S]*<\/Signature>/.exec(xml)?.[0] as string

function verify(xml: string): boolean {
  const verifier = new SignedXml({ publicCert: credentials.certificatePem })
  verifier.loadSignature(signatureOf(xml))
  try {
    return verifier.checkSignature(xml)
  } catch {
    return false
  }
}

describe('signDocument (Manual Técnico 150, §7.6 and §7.7)', () => {
  it('appends a verifiable signature after DE, referencing the CDC', () => {
    const { xml } = signDocument(unsigned, credentials)

    expect(xml).toContain('</DE><Signature xmlns="http://www.w3.org/2000/09/xmldsig#">')
    expect(xml).toContain(`<Reference URI="#${CDC}">`)
    expect(verify(xml)).toBe(true)
  })

  it('uses the algorithms of the manual', () => {
    const { xml } = signDocument(unsigned, credentials)

    expect(xml).toContain(
      '<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>'
    )
    expect(xml).toContain('http://www.w3.org/2001/04/xmldsig-more#rsa-sha256')
    expect(xml).toContain(
      '<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>' +
        '<Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>'
    )
    expect(xml).toContain('<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>')
  })

  it('returns the digest of the canonical DE, which the QR needs', () => {
    const { xml, digestValue } = signDocument(unsigned, credentials)
    const canonical = `<DE xmlns="${NS}" Id="${CDC}"><dDVId>8</dDVId></DE>`

    expect(digestValue).toBe(createHash('sha256').update(canonical).digest('base64'))
    expect(xml).toContain(`<DigestValue>${digestValue}</DigestValue>`)
  })

  it('sends only the certificate in KeyInfo', () => {
    const { xml } = signDocument(unsigned, credentials)

    expect(xml).toContain('<KeyInfo><X509Data><X509Certificate>')
    expect(xml).not.toMatch(/X509SubjectName|X509IssuerSerial|X509SKI|KeyValue|PRIVATE/)
  })

  it('stops verifying when the document changes', () => {
    const { xml } = signDocument(unsigned, credentials)

    expect(verify(xml.replace('<dDVId>8</dDVId>', '<dDVId>9</dDVId>'))).toBe(false)
  })

  it('refuses a document without DE', () => {
    expect(() => signDocument(`<rDE xmlns="${NS}"/>`, credentials)).toThrow()
  })
})
