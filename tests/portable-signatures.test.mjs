import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'vite'
import { PDFDocument } from 'pdf-lib'
import { pilotWithRecords, sampleDocuments } from '../src/fixtures.ts'

test('a prévia identifica a simulação, sem consultar o servidor ou gravar dados clínicos', async (t) => {
  const [{ output }] = await build({
    mode: 'portable',
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'src/signatures.ts', formats: ['es'] },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  })
  const js = output.find((part) => part.type === 'chunk').code
  assert.ok(!js.includes('FONO_SIGNING_P12') && !js.includes('child_process'))
  const { reviewDocument, confirmDocument, archivedPdf, fileDigest, identity } =
    await import(
      'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
    )
  const network = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Conexão externa inesperada')
  })
  const d = pilotWithRecords()
  const { receipt, report } = sampleDocuments(d)
  d.reports = [report]
  const before = JSON.stringify(d)
  const simulations = []
  for (const item of [
    report,
    receipt,
    d.carePlans[0],
    { kind: 'record', id: d.children[0].id },
  ]) {
    assert.equal(identity(d, item).child, d.children[0].name)
    const review = await reviewDocument(d, item, null, simulations)
    const { pdf, previewDigest, code } = review.proposal
    assert.equal(review.history.length, 0)
    assert.equal(await fileDigest(pdf), previewDigest)
    const doc = await PDFDocument.load(await pdf.arrayBuffer())
    assert.match(doc.getSubject(), /Simulação .* PDF sem assinatura digital/)
    assert.ok(doc.getSubject().endsWith(code))
    assert.equal(doc.getForm().getFields().length, 0)
    const simulated = await confirmDocument(item, null, review, '', simulations)
    const reopened = await reviewDocument(d, item, null, simulations)
    assert.equal(reopened.current, simulated.id)
    assert.equal(reopened.proposal, undefined)
    assert.equal(await archivedPdf(reopened.history[0], null), pdf)
    assert.notEqual(
      await fileDigest(new Blob([pdf, 'alterado'])),
      simulated.digest,
    )
  }
  assert.equal(network.mock.callCount(), 0)
  assert.equal(JSON.stringify(d), before)
  assert.equal(simulations.length, 4)
  const entry = simulations[0]
  d.children[0].name = 'Outra identificação'
  const revision = await reviewDocument(
    d,
    { kind: 'record', id: d.children[0].id },
    null,
    simulations,
  )
  assert.equal(revision.current, undefined)
  assert.equal(revision.history[0], entry)
  assert.ok(revision.proposal)
})
