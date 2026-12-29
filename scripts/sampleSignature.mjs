import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { fonts } from '../server/fonts.mjs'
import { signPdf } from '../server/signPdf.mjs'
import { renderReport } from '../src/documents.ts'
import { pilotWithRecords, sampleDocuments } from '../src/fixtures.ts'
import { prepareSignaturePdf } from '../src/signaturePage.ts'

function openssl(args, input) {
  const { status } = spawnSync('openssl', args, {
    input,
    stdio: ['pipe', 'ignore', 'ignore'],
    timeout: 15000,
    env: { PATH: process.env.PATH, LANG: 'C' },
  })
  if (status !== 0)
    throw new Error('Falha ao criar o certificado de teste com OpenSSL.')
}

export async function withTestCertificate(name, callback) {
  const password = randomBytes(32).toString('hex')
  const dir = await mkdtemp(join(tmpdir(), 'fono-exemplo-'))
  try {
    const key = join(dir, 'encrypted.pem')
    const cert = join(dir, 'public.pem')
    const path = join(dir, 'example.p12')
    const cn = name.replace(/[\\/+]/g, '\\$&')
    // O OpenSSL cifra a chave antes de gravá-la. As senhas vão apenas pela entrada padrão.
    openssl(
      [
        'req',
        '-newkey',
        'rsa:2048',
        '-x509',
        '-days',
        '7',
        '-sha256',
        '-utf8',
        '-subj',
        '/O=Exemplo Sílaba - Certificado de teste/CN=' + cn,
        '-addext',
        'basicConstraints=critical,CA:FALSE',
        '-addext',
        'keyUsage=critical,digitalSignature',
        '-passout',
        'stdin',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      password + '\n',
    )
    openssl(
      [
        'pkcs12',
        '-export',
        '-in',
        cert,
        '-inkey',
        key,
        '-passin',
        'stdin',
        '-passout',
        'stdin',
        '-out',
        path,
      ],
      password + '\n' + password + '\n',
    )
    return await callback({ path, password, name })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const { report } = sampleDocuments(pilotWithRecords())
  const { name, crfa } = report.author
  const source = await renderReport(report, fonts)
  const prepared = await prepareSignaturePdf(source, fonts, {
    name,
    crfa,
    demo: false,
    code: randomBytes(6).toString('hex').toUpperCase(),
    date: new Date().toISOString(),
  })
  const { bytes } = await withTestCertificate(name, (credential) =>
    signPdf(prepared, credential),
  )
  const pdf = 'Relatorio_Exemplo_Assinado_1.2.pdf'
  const hash = createHash('sha256').update(bytes).digest('hex')
  const archive = zipSync({
    [pdf]: bytes,
    'SHA256SUMS.txt': strToU8(`${hash}  ${pdf}\n`),
  })
  const output = 'dist/exemplos'
  await mkdir(output, { recursive: true })
  await writeFile(join(output, 'Exemplo_Assinatura_1.2.zip'), archive)
}
