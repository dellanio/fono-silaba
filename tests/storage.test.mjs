import test from 'node:test'
import assert from 'node:assert/strict'
import { changesQueue } from '../src/storage.ts'

test('retém os toques e reenvia a mesma operação antes de gravar a próxima', async () => {
  const calls = [],
    feedback = []
  const q = changesQueue(
    9,
    async (entry) => {
      calls.push(entry)
      if (calls.length === 1) throw Error('rede')
      return { revision: 9 + calls.length * 3 }
    },
    (s) => feedback.push(s),
  )
  q.add({ step: 1 })
  q.add({ step: 2 })
  await q.flush()
  assert.equal(feedback.at(-1).error, 'rede')
  assert.equal(q.revision, 9)
  assert.equal(calls.length, 1)
  await q.retry()
  assert.deepEqual(calls[0], calls[1])
  assert.equal(calls[2].revision, 15)
  assert.notEqual(calls[1].opId, calls[2].opId)
  assert.equal(calls[2].data.step, 2)
  assert.equal(feedback.at(-1).pending, 0)
  assert.equal(q.revision, 18)
})
