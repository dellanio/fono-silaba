import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, record, undo, finish, revise } from '../src/session.ts'
test('a vigésima tentativa é reversível e a seleção acompanha o toque', () => {
  const s = fresh()
  const n = record(s, { goal: 0, category: 0, delta: 1 })
  assert.deepEqual(n.rows, [
    [7, 2, 1],
    [4, 3, 1],
    [1, 0, 1],
  ])
  const a = record(n, { goal: 1, category: 2, delta: -1 })
  assert.equal(a.active, 1)
  assert.equal(a.rows[1][2], 0)
  assert.equal(record(a, { goal: 1, category: 2, delta: -1 }), a)
  assert.deepEqual(undo(a).rows, n.rows)
  assert.deepEqual(undo(undo(a)).rows, s.rows)
  assert.equal(undo(s), s)
})
test('uma evolução fechada não sofre novas baixas nem alterações sem revisão', () => {
  const s = finish(fresh(), 1)
  assert.equal(undo(s), s)
  assert.equal(record(s, { goal: 0, category: 1, delta: 1 }), s)
  assert.equal(finish(s, 2), s)
  const r = revise(s)
  assert.equal(r.closed, null)
  assert.equal(r.versions.length, 1)
  assert.equal(r.versions[0].closed, 1)
  assert.deepEqual(r.versions[0].rows, s.rows)
})
test('uma rodada vazia não permite concluir', () => {
  const s = fresh(true)
  assert.equal(finish(s, 2), s)
  assert.deepEqual(s.rows, [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ])
})
test('correção documenta o motivo e preserva apoio e erro anteriores', () => {
  const s = finish(fresh(), 22)
  const r = revise(s, 'Apoio anotado como erro')
  assert.equal(r.versions[0].reason, 'Apoio anotado como erro')
  const updated = record(record(r, { goal: 0, category: 2, delta: -1 }), {
    goal: 0,
    category: 1,
    delta: 1,
  })
  assert.deepEqual(updated.rows[0], [6, 3, 0])
  assert.deepEqual(updated.versions[0].rows[0], [6, 2, 1])
})
test('retorno sem comentário é preservado ao renovar o acesso', async () => {
  const { archiveFeedback } = await import('../src/domain.ts')
  assert.deepEqual(archiveFeedback([], { title: 'Sacola' }, ''), [
    { title: 'Sacola', comment: '' },
  ])
  assert.deepEqual(archiveFeedback([], { title: 'Sacola' }, null), [])
})
test('a aba que perdeu a versão atual não sobrescreve o salvamento mais recente', async () => {
  const { saveIfCurrent } = await import('../src/session.ts')
  let store = 'rascunho'
  const storage = { getItem: () => store, setItem: (_, next) => (store = next) }
  assert.equal(saveIfCurrent(storage, 'k', 'rascunho', 'fechada'), true)
  assert.equal(saveIfCurrent(storage, 'k', 'rascunho', 'outra'), false)
  assert.equal(store, 'fechada')
})
