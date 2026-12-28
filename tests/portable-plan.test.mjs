import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { build } from 'vite'
import { PDFDocument } from 'pdf-lib'
import { pilotWithPlan } from '../src/fixtures.ts'
import { documentName } from '../src/filenames.ts'

test('a prévia prepara o PDF da versão solicitada para download com as fontes incorporadas', async (t) => {
  // Compila o mesmo módulo da prévia, inclusive as fontes locais em base64.
  const [{ output }] = await build({
    mode: 'portable',
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'src/download.ts', formats: ['es'] },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  })
  const chunks = output.filter((part) => part.type === 'chunk')
  assert.equal(chunks.length, 1)
  const { downloadFile } = await import(
    'data:text/javascript;base64,' +
      Buffer.from(chunks[0].code).toString('base64')
  )
  const data = pilotWithPlan()
  const [plan] = data.carePlans
  let clicked = false
  let blob
  const anchor = {
    click() {
      clicked = true
      blob = resolveObjectURL(this.href)
      URL.revokeObjectURL(this.href)
    },
    remove() {},
  }
  globalThis.document = {
    body: {
      appendChild(element) {
        assert.equal(element, anchor)
      },
    },
    createElement(tag) {
      assert.equal(tag, 'a')
      return anchor
    },
  }
  t.after(() => {
    delete globalThis.document
    if (anchor.href) URL.revokeObjectURL(anchor.href)
  })
  const originalTimer = globalThis.setTimeout
  // A limpeza da URL da prévia não precisa manter o processo de teste aberto.
  t.mock.method(globalThis, 'setTimeout', (fn, delay, ...args) => {
    const timer = originalTimer(fn, delay, ...args)
    if (delay === 30000) timer.unref()
    return timer
  })
  await downloadFile(data, null, plan)
  assert.equal(clicked, true)
  assert.equal(anchor.download, documentName(plan))
  assert.equal(blob.type, 'application/pdf')
  const pdf = await PDFDocument.load(await blob.arrayBuffer())
  assert.equal(pdf.getPageCount(), 1)
  assert.equal(pdf.getCreator(), 'Fono infantil 0.9')
  const request = { kind: 'record', id: plan.childId }
  clicked = false
  await downloadFile(data, null, request)
  assert.equal(clicked, true)
  assert.match(anchor.download, /^Prontuario_.*\.pdf$/)
  assert.doesNotMatch(anchor.download, /Lia|Martins/)
  assert.equal(blob.type, 'application/pdf')
  const record = await PDFDocument.load(await blob.arrayBuffer())
  assert.ok(record.getPageCount() > 1)
  assert.equal(record.getCreator(), 'Fono infantil 1.0')
  await assert.rejects(
    downloadFile(data, null, { kind: 'record', id: 'inexistente' }),
  )
})
