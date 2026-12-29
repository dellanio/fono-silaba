import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes, X509Certificate } from 'node:crypto'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { before, after, test } from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { ApiError } from '../server/access.mjs'
import { signPdf } from '../server/signPdf.mjs'

let dir, pdf, certificate, options
const password = randomBytes(24).toString('hex')
const name = '  MARINA    Testes '
const cn = 'Márina Téstes'
const cpf = '12345678900'
function run(command, args, input) {
  const result = spawnSync(command, args, {
    input,
    encoding: 'utf8',
    timeout: 15000,
  })
  assert.equal(result.status, 0, command + ' falhou.')
  return result.stdout
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'fono-a1-test-'))
  const key = join(dir, 'encrypted.pem')
  const cert = join(dir, 'public.pem')
  run(
    'openssl',
    [
      'req',
      '-newkey',
      'rsa:2048',
      '-x509',
      '-days',
      '1',
      '-sha256',
      '-subj',
      '/CN=' + cn + ':' + cpf,
      '-utf8',
      '-addext',
      'basicConstraints=critical,CA:FALSE',
      '-passout',
      'stdin',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    password + '\n',
  )
  certificate = new X509Certificate(await readFile(cert))
  function exportP12(file, ...args) {
    const path = join(dir, file)
    run(
      'openssl',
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
        ...args,
      ],
      password + '\n' + password + '\n',
    )
    return path
  }
  options = { path: exportP12('test.p12'), password, name }
  exportP12('no-mac.p12', '-nomac')
  const doc = await PDFDocument.create()
  doc.addPage([310, 520]).drawText('Exemplo')
  pdf = await doc.save()
})
after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

test('assina com o titular conferido, sem incluir CPF no nome exibido ou mudar a página', async () => {
  const result = await signPdf(pdf, options)
  assert.equal(result.certificate, cn)
  assert.equal(
    result.fingerprint,
    certificate.fingerprint256.replaceAll(':', '').toLowerCase(),
  )
  assert.equal(result.validUntil, certificate.validToDate.toISOString())
  assert.ok(Buffer.isBuffer(result.bytes))
  assert.ok(result.bytes.includes('/SubFilter /ETSI.CAdES.detached'))
  assert.ok(!result.bytes.includes(cpf))
  assert.ok(!result.bytes.includes(password))
  const doc = await PDFDocument.load(result.bytes)
  assert.equal(doc.getPageCount(), 1)
  assert.deepEqual(doc.getPage(0).getSize(), { width: 310, height: 520 })

  // Ler os intervalos diretamente do PDF, sem o extrator usado no servidor.
  const [, end, offset, length] = /\/ByteRange \[0 (\d+) (\d+) (\d+)\]/
    .exec(result.bytes.toString('binary'))
    .map(Number)
  assert.equal(offset + length, result.bytes.length)
  const der = Buffer.from(
    result.bytes.toString('ascii', end + 1, offset - 1),
    'hex',
  )
  const content = join(dir, 'signed-content.bin')
  await writeFile(
    content,
    Buffer.concat([
      result.bytes.subarray(0, end),
      result.bytes.subarray(offset),
    ]),
  )
  run(
    'openssl',
    [
      'cms',
      '-verify',
      '-inform',
      'DER',
      '-binary',
      '-content',
      content,
      '-CAfile',
      join(dir, 'public.pem'),
      '-purpose',
      'any',
      '-cades',
      '-out',
      join(dir, 'verified.bin'),
    ],
    der,
  )
  assert.deepEqual(
    await readFile(join(dir, 'verified.bin')),
    await readFile(content),
  )

  const path = join(dir, 'signed.pdf')
  await writeFile(path, result.bytes)
  if (!spawnSync('pdfsig', ['-v']).error) {
    const report = run('pdfsig', ['-nocert', path])
    assert.match(report, /Signature Validation: Signature is Valid/)
    assert.match(report, /Total document signed/)
    const changed = Buffer.from(result.bytes)
    const position = changed.indexOf('/Reason')
    assert.ok(position > 0)
    changed[position + 1] = 88
    await writeFile(path, changed)
    assert.doesNotMatch(
      run('pdfsig', ['-nocert', path]),
      /Signature Validation: Signature is Valid/,
    )
  }
})

function fails(overrides, pattern, status = 400) {
  return assert.rejects(signPdf(pdf, { ...options, ...overrides }), (error) => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, status)
    assert.match(error.message, pattern)
    for (const privateText of [dir, password, cpf, cn])
      assert.ok(!error.message.includes(privateText))
    return true
  })
}

test('recusa senha errada, vazia ou com quebra de linha sem expor dados locais', async () => {
  for (const wrong of ['incorreta', '', password + '\ninjeção'])
    await fails({ password: wrong }, /senha/)
})
test('recusa divergência no nome do titular', async () => {
  await fails({ name: 'Outra Pessoa' }, /titular/)
})
test('recusa certificado vencido ou ainda fora do período de validade', async () => {
  await fails(
    { now: new Date(certificate.validToDate.getTime() + 1000) },
    /validade/,
  )
  await fails(
    { now: new Date(certificate.validFromDate.getTime() - 1000) },
    /validade/,
  )
})
test('exige integridade autenticada mesmo com a chave privada cifrada', async () => {
  await fails({ path: join(dir, 'no-mac.p12') }, /certificado/)
})
test('recusa links simbólicos e arquivos grandes sem exibir o caminho', async () => {
  const path = join(dir, 'link.p12')
  await symlink(options.path, path)
  await fails({ path }, /servidor/, 503)
  const big = join(dir, 'big.p12')
  await writeFile(big, Buffer.alloc(1024 * 1024 + 1))
  await fails({ path: big }, /certificado/)
})
