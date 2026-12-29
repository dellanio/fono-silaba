import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startLocal } from '../server/index.mjs'
import { asOwner } from '../server/database.mjs'
import { digest } from '../server/access.mjs'
import { createBackup, restoreBackup } from '../scripts/backup.mjs'
import { today } from '../src/clinic.ts'
import { pilotWithRecords } from '../src/fixtures.ts'
import { record } from '../src/session.ts'

test('equipe de um consultório com contas independentes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'fono-equipe-'))
  const directory = join(root, 'original')
  let now = Date.now()
  const settings = { port: 0, directory, clock: () => now }
  let app
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
  app = await startLocal(settings)

  async function request(path, user, body, status = 200, headers = {}) {
    const res = await fetch(app.url + '/api/' + path, {
      method: !body ? 'GET' : path === 'data' ? 'PUT' : 'POST',
      headers: {
        Origin: app.url,
        Cookie: user?.cookie || '',
        'X-Fono': '1',
        'Content-Type': 'application/json',
        ...headers,
      },
      body: body && JSON.stringify(body),
    })
    const result = await res.json()
    assert.equal(
      res.status,
      status,
      path + ' • ' + (result.error || res.status),
    )
    assert.match(res.headers.get('cache-control'), /no-store/)
    if (!res.ok) assert.equal(typeof result.error, 'string')
    if (res.headers.has('set-cookie'))
      result.cookie = res.headers.get('set-cookie').split(';')[0]
    return result
  }

  async function register(tag, profile = {}) {
    const credentials = {
      email: tag + '@example.invalid',
      password: randomUUID(),
      profile: {
        name: 'Pessoa ' + tag,
        profession: 'Fonoaudióloga',
        crfa: 'Exemplo ' + tag,
        office: 'Consultório ' + tag,
        logo: '',
        ...profile,
      },
    }
    const initial = await request('register', null, credentials)
    return { ...initial, credentials }
  }

  const team = (user, action, body, status) =>
    request(
      'team/' + action,
      user,
      { revision: user.revision, ...body },
      status,
    )
  const refresh = async (user) => Object.assign(user, await request('me', user))
  const login = async (user) =>
    Object.assign(user, await request('login', null, user.credentials))
  const owner = await register('titular')
  const pro = await register('profissional')
  const desk = await register('recepcao')
  const seed = pilotWithRecords(owner.data.profile)
  const [lia, caio, alice, bento] = seed.children
  const privateNote = 'Observação exclusiva desta sessão de teste'
  const save = (data, status) =>
    request(
      'data',
      owner,
      {
        opId: randomUUID(),
        revision: owner.revision,
        data,
      },
      status,
    )
  await save(seed)
  await refresh(owner)
  const invite = (user, role, status) =>
    team(owner, 'invite', { email: user.email, role }, status)
  const board = (user, officeId, status) =>
    team(user, 'board', { officeId }, status)
  const apply = (user, officeId, boardRevision, command, status) =>
    team(user, 'apply', { officeId, boardRevision, command }, status)
  const booking = (providerId, childId) => ({
    kind: 'book',
    providerId,
    childId,
    date: today(),
    time: '11:00',
    duration: 45,
    weeks: 1,
  })

  await t.test(
    'as rotas exigem sessão, origem local e revisão da conta autenticada',
    async () => {
      for (const action of [
        'list',
        'invite',
        'accept',
        'revoke',
        'leave',
        'board',
        'apply',
      ]) {
        const path = 'team/' + action
        await request(path, null, {}, 401)
        await request(path, owner, {}, 403, {
          Origin: 'https://fora.example.invalid',
        })
        await request(path, owner, {}, 403, { 'X-Fono': '' })
        await team(owner, action, { revision: pro.revision }, 409)
      }
      await invite(owner, 'professional', 400)
      await invite(pro, 'owner', 400)
      assert.deepEqual(await team(owner, 'list'), { members: [], offices: [] })
    },
  )

  await t.test(
    'o código vale 48 horas, exige a conta convidada e fica no banco só como SHA-256',
    async () => {
      const { code, expires } = await invite(pro, 'professional')
      assert.equal(expires, now + 48 * 3600000)
      const { members } = await team(owner, 'list')
      assert.equal(members[0].status, 'pending')
      assert.ok(!JSON.stringify(members).includes(code))
      assert.ok(!('digest' in members[0]))
      const { rows } = await app.db.query('SELECT * FROM team_members')
      assert.equal(rows[0].digest, digest(code))
      assert.ok(!JSON.stringify(rows).includes(code))
      await invite(pro, 'reception', 409)
      await team(desk, 'accept', { code }, 404)
      await board(pro, members[0].id, 403)
      now = expires
      // O login local dura menos que o convite.
      for (const user of [owner, pro, desk]) await login(user)
      await team(pro, 'accept', { code }, 404)
      assert.equal((await team(owner, 'list')).members[0].status, 'expired')
    },
  )

  await t.test(
    'cancelar um convite impede o aceite mesmo antes do prazo',
    async () => {
      const { code } = await invite(desk, 'reception')
      const { members } = await team(owner, 'list')
      const invitation = members.find((m) => m.status === 'pending')
      await team(owner, 'revoke', { id: invitation.id })
      await team(desk, 'accept', { code }, 404)
      assert.deepEqual((await team(desk, 'list')).offices, [])
    },
  )

  await t.test(
    'um perfil de recepção não assume a autoria de atendimentos por engano',
    async () => {
      const visitor = await register('auxiliar', {
        profession: 'Recepção',
        crfa: 'Não se aplica',
      })
      const { code } = await invite(visitor, 'professional')
      await team(visitor, 'accept', { code }, 400)
      assert.deepEqual((await team(visitor, 'list')).offices, [])
      const invitation = (await team(owner, 'list')).members.find(
        (m) => m.email === visitor.email,
      )
      assert.equal(invitation.status, 'pending')
      await team(owner, 'revoke', { id: invitation.id })
      const deskInvite = await invite(visitor, 'reception')
      await team(visitor, 'accept', { code: deskInvite.code })
      const [office] = (await team(visitor, 'list')).offices
      assert.equal(office.role, 'reception')
      await team(visitor, 'leave', { id: office.id })
    },
  )

  async function joinOffice(user, role) {
    const { code } = await invite(user, role)
    await team(user, 'accept', { code })
    await team(user, 'accept', { code }, 404)
    const { members, offices } = await team(user, 'list')
    assert.deepEqual(members, [])
    assert.equal(offices.length, 1)
    assert.equal(offices[0].office, seed.profile.office)
    assert.equal(offices[0].role, role)
    return offices[0].id
  }
  const proId = await joinOffice(pro, 'professional')
  const deskId = await joinOffice(desk, 'reception')
  await t.test(
    'cada vínculo só vale para sua conta e não dá acesso à gestão da titular',
    async () => {
      await invite(pro, 'reception', 409)
      await board(pro, deskId, 403)
      await board(desk, proId, 403)
      await team(desk, 'revoke', { id: proId }, 403)
      await team(pro, 'leave', { id: deskId }, 403)
      assert.deepEqual((await board(pro, 'own')).data, pro.data)
      assert.deepEqual((await board(owner, 'own')).data, seed)
      const {
        rows: [account],
      } = await app.db.query('SELECT id FROM accounts WHERE email=$1', [
        pro.email,
      ])
      await app.db.transaction(async (tx) => {
        await asOwner(tx, account.id)
        assert.deepEqual(
          (await tx.query('SELECT * FROM team_members')).rows,
          [],
        )
        await tx.exec('SET LOCAL ROLE fono_team_reader')
        assert.deepEqual((await tx.query('SELECT id FROM team_members')).rows, [
          { id: proId },
        ])
      })
    },
  )

  let ownerSlot, proSlot
  await t.test(
    'a recepção agenda horários simultâneos em agendas distintas e recebe apenas dados de agenda',
    async () => {
      const view = await board(desk, deskId)
      assert.ok(!('data' in view))
      assert.equal(view.board.role, 'reception')
      assert.ok(
        view.board.children.every(
          (c) => Object.keys(c).sort().join(',') === 'id,name',
        ),
      )
      assert.ok(view.board.slots.every((a) => !a.canAttend && !a.clinical))
      const json = JSON.stringify(view)
      for (const privateValue of [
        lia.guardians[0].name,
        lia.history.speech,
        lia.complaint,
        pro.email,
        lia.goals[0].name,
        seed.visits[0].family.activity.title,
      ])
        assert.ok(!json.includes(privateValue))
      const rev = view.board.revision
      const first = await apply(desk, deskId, rev, booking('own', lia.id))
      assert.ok(!('data' in first))
      assert.ok(first.board.revision > rev)
      ownerSlot = first.board.slots.find(
        (a) => a.time === '11:00' && a.providerId === 'own',
      )
      assert.equal(ownerSlot.childName, lia.name)
      await apply(desk, deskId, rev, booking(proId, caio.id), 409)
      await apply(
        desk,
        deskId,
        first.board.revision,
        booking(proId, lia.id),
        400,
      )
      const second = await apply(
        desk,
        deskId,
        first.board.revision,
        booking(proId, caio.id),
      )
      proSlot = second.board.slots.find((a) => a.providerId === proId)
      assert.equal(proSlot.childName, caio.name)
      assert.equal(proSlot.time, ownerSlot.time)
      assert.equal(proSlot.providerName, pro.data.profile.name)
      await apply(
        desk,
        deskId,
        second.board.revision,
        booking(proId, alice.id),
        400,
      )
      await team(owner, 'list', {}, 409)
      await refresh(owner)
      assert.equal(owner.revision, second.board.revision)
      assert.deepEqual((await request('me', desk)).data, desk.data)
    },
  )

  await t.test(
    'o salvamento comum não cria nem troca o profissional de horários da equipe',
    async () => {
      const appointment = owner.data.appointments.find(
        (a) => a.id === proSlot.id,
      )
      const newSlot = { ...appointment, id: randomUUID(), time: '12:00' }
      await save(
        { ...owner.data, appointments: [...owner.data.appointments, newSlot] },
        403,
      )
      const changed = structuredClone(owner.data)
      const slot = changed.appointments.find((a) => a.id === appointment.id)
      delete slot.providerId
      delete slot.providerName
      await save(changed, 400)
      assert.deepEqual((await request('me', owner)).data, owner.data)
    },
  )

  await t.test(
    'a profissional só atende a própria agenda e a recepção não lança nem lê evolução',
    async () => {
      const agenda = await board(pro, proId)
      assert.ok(
        agenda.board.slots.every(
          (slot) => !slot.clinical && !slot.sessionRevision,
        ),
      )
      const openSlot = (slotId) =>
        team(pro, 'board', { officeId: proId, slotId })
      const wrongSlot = await openSlot(ownerSlot.id)
      assert.ok(wrongSlot.board.slots.every((slot) => !slot.clinical))
      const forDesk = await team(desk, 'board', {
        officeId: deskId,
        slotId: proSlot.id,
      })
      assert.ok(forDesk.board.slots.every((slot) => !slot.clinical))
      const view = await openSlot(proSlot.id)
      assert.ok(!('data' in view))
      assert.equal(view.board.role, 'professional')
      assert.deepEqual(view.board.children, [])
      assert.equal(view.board.slots.length, 1)
      assert.ok(!JSON.stringify(view).includes(lia.name))
      const [slot] = view.board.slots
      assert.equal(slot.id, proSlot.id)
      assert.ok(slot.canAttend)
      const session = record(slot.clinical.session, {
        goal: 0,
        category: 0,
        delta: 1,
      })
      session.note.observation = privateNote
      const command = { kind: 'session', id: slot.id, session, finish: false }
      const rev = view.board.revision
      await apply(desk, deskId, rev, command, 403)
      await apply(pro, proId, rev, { ...command, id: ownerSlot.id }, 403)
      await apply(pro, proId, rev, booking(proId, alice.id), 403)
      await apply(
        pro,
        proId,
        rev,
        {
          ...command,
          finish: true,
          session: {
            ...session,
            author: { name: seed.profile.name, crfa: seed.profile.crfa },
          },
        },
        400,
      )
      const result = await apply(pro, proId, rev, command)
      assert.ok(result.board.slots.every((slot) => !slot.clinical))
      const draft = await openSlot(proSlot.id)
      assert.equal(draft.board.slots[0].visit, 'draft')
      assert.equal(
        draft.board.slots[0].clinical.session.note.observation,
        privateNote,
      )
      const after = await board(desk, deskId)
      assert.ok(!JSON.stringify(after).includes(privateNote))
      await apply(
        desk,
        deskId,
        draft.board.revision,
        { kind: 'status', id: slot.id, status: 'cancelled' },
        400,
      )
      // A recepção altera OUTRO horário depois que o rascunho foi aberto.
      const unrelated = await apply(desk, deskId, draft.board.revision, {
        kind: 'status',
        id: ownerSlot.id,
        status: 'justified',
      })
      assert.ok(unrelated.board.revision > draft.board.revision)
      assert.ok(unrelated.board.slots.every((s) => !s.sessionRevision))
      const saveSession = (opened, expected) =>
        team(
          pro,
          'apply',
          {
            officeId: proId,
            boardRevision: opened.revision,
            sessionRevision: opened.slots[0].sessionRevision,
            command: { ...command, finish: true },
          },
          expected,
        )
      await saveSession(view.board, 409) // A sessão de origem já mudou.
      const done = await saveSession(draft.board, 200)
      await saveSession(draft.board, 409) // Outra aba não substitui a sessão.
      assert.equal(
        (await board(desk, deskId)).board.slots.find(
          (s) => s.id === ownerSlot.id,
        ).status,
        'justified',
      )
      assert.equal(done.board.slots[0].visit, 'closed')
      assert.equal(done.board.slots[0].status, 'present')
      await apply(pro, proId, done.board.revision, command, 403)
      await refresh(owner)
      const visit = owner.data.visits.find((v) => v.appointmentId === slot.id)
      assert.equal(visit.session.note.observation, privateNote)
      assert.deepEqual(visit.session.rows[0], [1, 0, 0])
      const { name, crfa } = pro.data.profile
      assert.deepEqual(visit.session.author, { name, crfa })
      assert.deepEqual((await request('me', pro)).data, pro.data)
      assert.deepEqual(owner.data.billing, seed.billing)
      assert.ok(
        !JSON.stringify(await board(desk, deskId)).includes(privateNote),
      )
    },
  )

  await t.test(
    'a titular agenda uma criança sem consentimento, mas a profissional não pode ver metas nem abrir sessão',
    async () => {
      const result = await apply(owner, 'own', owner.revision, {
        ...booking(proId, bento.id),
        time: '12:00',
      })
      assert.equal(result.revision, result.board.revision)
      assert.equal(
        result.data.appointments.length,
        owner.data.appointments.length + 1,
      )
      await refresh(owner)
      assert.deepEqual(owner.data, result.data)
      const { board: current } = await team(pro, 'board', {
        officeId: proId,
        slotId: result.board.slots.find(
          (a) => a.childId === bento.id && a.providerId === proId,
        ).id,
      })
      const blocked = current.slots.find((s) => s.childId === bento.id)
      assert.equal(blocked.canAttend, false)
      assert.ok(!blocked.clinical)
      await apply(
        pro,
        proId,
        current.revision,
        { kind: 'session', id: blocked.id, session: {}, finish: false },
        403,
      )
      const moved = await apply(pro, proId, current.revision, {
        kind: 'move',
        id: blocked.id,
        date: blocked.date,
        time: '13:00',
        duration: 30,
      })
      const original = moved.board.slots.find((s) => s.id === blocked.id)
      const next = moved.board.slots.find((s) => s.time === '13:00')
      assert.equal(original.status, 'cancelled')
      assert.equal(next.providerId, proId)
      assert.equal(next.childId, bento.id)
      assert.ok(!next.clinical)
      await refresh(owner)
    },
  )

  await t.test(
    'revogação e saída encerram os acessos, sem apagar registros ou reabrir a agenda antiga',
    async () => {
      await team(owner, 'revoke', { id: proId })
      await board(pro, proId, 403)
      await apply(
        pro,
        proId,
        owner.revision,
        { kind: 'status', id: proSlot.id, status: 'missed' },
        403,
      )
      assert.deepEqual((await team(pro, 'list')).offices, [])
      const freshId = await joinOffice(pro, 'professional')
      assert.notEqual(freshId, proId)
      assert.deepEqual((await board(pro, freshId)).board.slots, [])
      await team(desk, 'leave', { id: deskId })
      await board(desk, deskId, 403)
      assert.deepEqual((await request('me', owner)).data, owner.data)
    },
  )

  await t.test(
    'restaurar um backup exige novos convites e mantém as evoluções',
    async () => {
      const { code } = await invite(desk, 'reception')
      const backup = join(root, 'backup')
      const restored = join(root, 'restaurado')
      await app.close()
      await createBackup(directory, backup)
      await restoreBackup(backup, restored)
      app = await startLocal({ ...settings, directory: restored })
      for (const user of [owner, pro, desk]) await login(user)
      assert.deepEqual((await team(pro, 'list')).offices, [])
      await team(desk, 'accept', { code }, 404)
      assert.ok(
        (await team(owner, 'list')).members.every(
          (m) => !['active', 'pending'].includes(m.status),
        ),
      )
      assert.ok(
        owner.data.visits.some(
          (v) => v.session.note.observation === privateNote,
        ),
      )
    },
  )
})
