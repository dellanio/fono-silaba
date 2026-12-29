import { spawn } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { constants, mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib'
import { Signer, SignPdf } from '@signpdf/signpdf'
import { extractSignature, SUBFILTER_ETSI_CADES_DETACHED } from '@signpdf/utils'
import { PDFDocument } from 'pdf-lib'
import { ApiError } from './access.mjs'

const maxP12 = 1024 * 1024
const maxPdf = 20 * 1024 * 1024
const invalid = () =>
  new ApiError(400, 'Confira o certificado A1 e a senha informada.')
const unavailable = () =>
  new ApiError(
    503,
    'Não foi possível assinar e verificar o PDF neste servidor.',
  )

// A senha só passa pelo descritor 3. Nunca propagar os diagnósticos do
// OpenSSL, que podem incluir atributos do titular e caminhos locais.
function openssl(args, input, secret) {
  return new Promise((resolve, reject) => {
    const child = spawn('openssl', args, {
      env: { PATH: process.env.PATH, LANG: 'C' },
      stdio: ['pipe', 'pipe', 'pipe', secret ? 'pipe' : 'ignore'],
      timeout: 10000,
      killSignal: 'SIGKILL',
    })
    const output = []
    const diagnostics = []
    let size = 0
    for (const [pipe, chunks] of [
      [child.stdout, output],
      [child.stderr, diagnostics],
    ]) {
      pipe.on('data', (chunk) => {
        size += chunk.length
        if (size > 2 * maxP12) child.kill('SIGKILL')
        else chunks.push(chunk)
      })
    }
    child.on('error', () => reject(unavailable()))
    child.on('close', (code, signal) => {
      if (signal || size > 2 * maxP12) reject(unavailable())
      else if (code !== 0)
        reject(args[0] === 'pkcs12' ? invalid() : unavailable())
      else
        resolve({
          data: Buffer.concat(output),
          info: Buffer.concat(diagnostics).toString(),
        })
    })
    // Uma rejeição precoce pelo processo pode fechar os canais de entrada.
    for (const pipe of child.stdio)
      pipe?.on('error', () => child.kill('SIGKILL'))
    child.stdin.end(input)
    if (secret) child.stdio[3].end(secret)
  })
}

// Lê o arquivo configurado uma vez, sem seguir links. O mesmo conteúdo
// protegido pelo MAC será usado para inspecionar e para assinar.
async function readCredential(path) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  try {
    const stat = await file.stat()
    const { size } = stat
    if (!stat.isFile() || !size || size > maxP12) throw invalid()
    const bytes = Buffer.alloc(size)
    const { bytesRead } = await file.read(bytes)
    if (bytesRead !== size) throw invalid()
    return bytes
  } finally {
    await file.close()
  }
}

function cleanName(value) {
  return typeof value === 'string'
    ? value
        .replace(/\s*:\s*\d{3}\.?\d{3}\.?\d{3}-?\d{2}\s*$/u, '')
        .trim()
        .replace(/\s+/gu, ' ')
    : ''
}
const comparable = (value) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
function certificates(bytes) {
  return (
    bytes
      .toString()
      .match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ||
    []
  ).map((pem) => new X509Certificate(pem))
}

async function inspect(p12, secret, name, now) {
  const read = (...options) =>
    openssl(['pkcs12', '-nokeys', '-passin', 'fd:3', ...options], p12, secret)
  const { data, info } = await read('-info', '-clcerts')
  const certs = certificates(data)
  if (
    !/^MAC: /m.test(info) ||
    info.match(/^Shrouded Keybag:/gm)?.length !== 1 ||
    /^Key bag/m.test(info) ||
    certs.length !== 1
  )
    throw invalid()
  const [cert] = certs
  if (!(now >= cert.validFromDate && now <= cert.validToDate))
    throw new ApiError(400, 'O certificado está fora do prazo de validade.')
  const certificate = cleanName(cert.toLegacyObject().subject.CN)
  if (
    !certificate ||
    /[\p{C}\d:()\\]/u.test(certificate) ||
    comparable(certificate) !== comparable(cleanName(name))
  )
    throw new ApiError(
      400,
      'O nome do titular do certificado não corresponde ao nome da profissional.',
    )
  const chain =
    info.match(/^Certificate bag/gm)?.length > 1
      ? certificates((await read('-cacerts')).data)
      : []
  return { cert, certificate, chain }
}

async function signAndVerify(
  bytes,
  now,
  dir,
  p12,
  secret,
  { cert, certificate, chain },
) {
  const key = join(dir, 'credential.p12')
  const leaf = join(dir, 'leaf.pem')
  const issuers = join(dir, 'chain.pem')
  const content = join(dir, 'content.bin')
  const save = (path, data) =>
    writeFile(path, data, { mode: 0o600, flag: 'wx' })
  // Somente o P12 original cifrado. A chave privada é aberta dentro do
  // OpenSSL, que confere a correspondência com o certificado indicado.
  await save(key, p12)
  await save(leaf, cert.toString())
  if (chain.length) await save(issuers, chain.join('\n'))
  class CmsSigner extends Signer {
    async sign(input) {
      const { data } = await openssl(
        [
          'cms',
          '-sign',
          '-binary',
          '-cades',
          '-nosmimecap',
          '-md',
          'sha256',
          '-outform',
          'DER',
          '-signer',
          leaf,
          '-inkey',
          key,
          '-passin',
          'fd:3',
          ...(chain.length ? ['-certfile', issuers] : []),
        ],
        input,
        secret,
      )
      return data
    }
  }
  const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false })
  pdflibAddPlaceholder({
    pdfDoc,
    name: certificate,
    reason: 'Assinatura digital',
    contactInfo: '',
    location: '',
    signingTime: now,
    signatureLength: 65536,
    subFilter: SUBFILTER_ETSI_CADES_DETACHED,
  })
  const prepared = await pdfDoc.save({ useObjectStreams: false })
  const signed = await new SignPdf().sign(prepared, new CmsSigner(), now)
  const {
    signature,
    signedData,
    ByteRange: [start, end, offset, length],
  } = extractSignature(signed)
  if (
    start !== 0 ||
    offset + length !== signed.length ||
    signed[end] !== 60 ||
    signed[offset - 1] !== 62
  )
    throw unavailable()
  await save(content, signedData)
  // Verifica a integridade do PDF final com o certificado selecionado.
  // Não atesta confiança pública na cadeia nem consulta revogações.
  await openssl(
    [
      'cms',
      '-verify',
      '-inform',
      'DER',
      '-content',
      content,
      '-binary',
      '-cades',
      '-nointern',
      '-certfile',
      leaf,
      '-CAfile',
      leaf,
      '-partial_chain',
      '-purpose',
      'any',
      '-out',
      devNull,
    ],
    Buffer.from(signature, 'binary'),
  )
  return signed
}

export async function signPdf(
  bytes,
  { path, password, name, now = new Date() },
) {
  if (
    typeof password !== 'string' ||
    !password ||
    /[\r\n\0]/.test(password) ||
    Buffer.byteLength(password) > 512
  )
    throw invalid()
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maxPdf)
    throw unavailable()
  const secret = Buffer.from(password + '\n')
  let p12
  try {
    p12 = await readCredential(path)
    const identity = await inspect(p12, secret, name, now)
    const dir = await mkdtemp(join(tmpdir(), 'fono-sign-'))
    try {
      const signed = await signAndVerify(bytes, now, dir, p12, secret, identity)
      const { cert, certificate } = identity
      return {
        bytes: signed,
        certificate,
        fingerprint: cert.fingerprint256.replaceAll(':', '').toLowerCase(),
        validUntil: cert.validToDate.toISOString(),
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw unavailable()
  } finally {
    secret.fill(0)
    p12?.fill(0)
  }
}
