import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pilot } from '../src/fixtures.ts'
import { validateClinic } from '../src/clinic.ts'
import { forFamily } from '../src/domain.ts'
import {
  activitiesFor,
  publicActivity,
  summaryDraft,
  validSummary,
  sharedTask,
} from '../src/portal.ts'

test('resumo usa só a atividade e a orientação de uma evolução finalizada', () => {
  const [current, done] = pilot().visits
  assert.equal(summaryDraft(current), undefined)
  const { activity, guidance, observation, next } = done.session.note
  const text = summaryDraft(done)
  assert.ok(text.includes(activity) && text.includes(guidance))
  for (const privateText of [
    observation,
    next,
    done.session.author.name,
    done.goals[0].name,
  ])
    assert.ok(!text.includes(privateText))
  done.session.note.activity = ''
  done.session.note.guidance = ''
  assert.equal(summaryDraft(done), '')
  done.session.note.guidance = 'a'.repeat(900)
  assert.equal(summaryDraft(done), '', 'não cortar uma orientação no meio')
})

test('reaproveitar atividade nunca transporta o resumo, nem outros campos do link', () => {
  const d = pilot()
  const [current, done] = d.visits
  const activity = current.family.activity
  const extra = {
    ...activity,
    summary: 'Texto particular',
    next: 'Notas clínicas',
  }
  const task = sharedTask(extra, '  Resumo aprovado  ')
  assert.deepEqual(task, { ...activity, summary: 'Resumo aprovado' })
  assert.deepEqual(sharedTask(extra), activity)
  assert.deepEqual(forFamily(task), activity)
  const link = {
    visitId: done.id,
    task: { ...task, next: 'Sigilo' },
    response: 'Outro texto',
  }
  assert.deepEqual(publicActivity(link).task, task)
  assert.deepEqual(activitiesFor(d, current, [link]), [activity])
  done.family.shared = task
  done.family.expires = Date.now() + 100000
  assert.doesNotThrow(() => validateClinic(d))
  for (const summary of [null, 1, '', '  ', 'a\0b', 'a'.repeat(701)]) {
    assert.equal(validSummary(summary), false)
    done.family.shared.summary = summary
    assert.throws(() => validateClinic(d))
  }
  assert.ok(validSummary('a'.repeat(700)))
})
