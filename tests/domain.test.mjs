import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adjust, total, percent, summary, forFamily } from '../src/domain.ts'

const rows = Object.freeze([
  Object.freeze([6, 2, 1]),
  Object.freeze([4, 3, 1]),
  Object.freeze([1, 0, 1]),
])

test('o vigésimo toque muda só a meta escolhida e permite desfazer', () => {
  const updated = adjust(rows, { goal: 0, category: 0, delta: 1 })
  assert.deepEqual(updated, [
    [7, 2, 1],
    [4, 3, 1],
    [1, 0, 1],
  ])
  assert.deepEqual(updated.map(total), [10, 8, 2])
  assert.deepEqual(updated.map(percent), [70, 50, 50])
  assert.deepEqual(adjust(updated, { goal: 0, category: 0, delta: -1 }), rows)
})

test('corrige apoio e erro sem alterar os acertos', () => {
  const corrected = adjust(rows, { goal: 1, category: 1, delta: -1 })
  const final = adjust(corrected, { goal: 2, category: 2, delta: 1 })
  assert.deepEqual(final, [
    [6, 2, 1],
    [4, 2, 1],
    [1, 0, 2],
  ])
  assert.deepEqual(final.map(percent), [67, 57, 33])
})

test('ignora saldo negativo, índice inválido e incrementos não unitários', () => {
  for (const [goal, category, delta] of [
    [2, 1, -1],
    [3, 0, 1],
    [-1, 0, 1],
    [1.5, 1, 1],
    [0, -1, 1],
    [0, 3, 1],
    [0, 0.5, 1],
    [0, 1, 2],
    [0, 1, 0],
  ]) {
    assert.equal(adjust(rows, { goal, category, delta }), rows)
  }
})

test('distingue ausência de tentativas de desempenho de zero por cento', () => {
  assert.equal(percent([0, 0, 0]), null)
  assert.equal(percent([0, 1, 0]), 0)
  assert.equal(percent([1, 0, 0]), 100)
})

test('o resumo associa cada percentual à respectiva meta e omite as metas sem tentativas', () => {
  const text = summary(
    ['Nomear objetos', 'Formar frases', 'Alternar turnos'],
    [
      [7, 2, 1],
      [0, 0, 0],
      [0, 1, 1],
    ],
  )
  assert.match(text, /Nomear objetos.*7.*10.*70%/)
  assert.match(text, /Alternar turnos.*0.*2.*0%/)
  assert.doesNotMatch(text, /Formar frases/)
  assert.equal(summary(['Nomear objetos'], [[0, 0, 0]]), '')
})

test('compartilha exclusivamente os três campos da atividade, sem alterar o registro privado', () => {
  const selected = {
    title: 'A sacola surpresa',
    instructions: 'Escolham três objetos.',
    frequency: 'Uma vez nesta semana',
  }
  const source = Object.freeze({
    ...selected,
    diagnosis: 'privado',
    goals: rows,
    guardianPhone: 'privado',
    userId: 2,
    record: 'privado',
  })
  const copy = forFamily(source)
  assert.deepEqual(copy, selected)
  copy.title = 'Outra atividade'
  assert.equal(source.title, selected.title)
})
