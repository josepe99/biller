import forge from 'node-forge'

/** Self-signed RSA 2048 certificate. Only for tests: SIFEN requires one issued by a PSC. */
export function createTestCertificate(commonName = 'Biller test') {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048 })
  const certificate = forge.pki.createCertificate()
  certificate.publicKey = keys.publicKey
  certificate.serialNumber = '01'
  certificate.validity.notBefore = new Date('2026-01-01T00:00:00Z')
  certificate.validity.notAfter = new Date('2036-01-01T00:00:00Z')
  const attributes = [{ name: 'commonName', value: commonName }]
  certificate.setSubject(attributes)
  certificate.setIssuer(attributes)
  certificate.sign(keys.privateKey, forge.md.sha256.create())

  return {
    privateKeyPem: forge.pki.privateKeyToPem(keys.privateKey),
    certificatePem: forge.pki.certificateToPem(certificate),
  }
}
