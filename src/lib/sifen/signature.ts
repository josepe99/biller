import { SignedXml } from 'xml-crypto'

/**
 * Enveloped XML signature of an electronic document.
 * DNIT, Manual Técnico SIFEN v150, §7.6, §7.7 and Schema XML 1.
 */
export interface SigningCredentials {
  privateKeyPem: string
  certificatePem: string
}

export interface SignedDocument {
  xml: string
  /** DigestValue of the DE element, part of the QR code. */
  digestValue: string
}

const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315'
const EXCLUSIVE_C14N = 'http://www.w3.org/2001/10/xml-exc-c14n#'
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature'
const RSA_SHA256 = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'
const SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256'

const DE = "//*[local-name(.)='DE']"

export function signDocument(xml: string, credentials: SigningCredentials): SignedDocument {
  const signer = new SignedXml({
    privateKey: credentials.privateKeyPem,
    publicCert: credentials.certificatePem,
    signatureAlgorithm: RSA_SHA256,
    canonicalizationAlgorithm: C14N,
    getKeyInfoContent: SignedXml.getKeyInfoContent,
  })
  signer.addReference({
    xpath: DE,
    transforms: [ENVELOPED, EXCLUSIVE_C14N],
    digestAlgorithm: SHA256,
  })
  signer.computeSignature(xml, { location: { reference: DE, action: 'after' } })

  const signed = signer.getSignedXml()
  const digestValue = /<DigestValue>([^<]+)<\/DigestValue>/.exec(signed)?.[1]
  if (!digestValue) throw new Error('The document could not be signed')
  return { xml: signed, digestValue }
}
