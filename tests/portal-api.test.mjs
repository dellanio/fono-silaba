import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { startLocal } from '../server/index.mjs'
import { asOwner } from '../server/database.mjs'
import { documentName } from '../src/filenames.ts'
import { makeCarePlan } from '../src/carePlans.ts'
import {
  example,
  openVisit,
  updateVisit,
  addDays,
  today,
} from '../src/clinic.ts'

const day = 86_400_000
const digest = (token) => createHash('sha256').update(token).digest('hex')

test('portal da família com dois consultórios e acesso sem login', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'fono-portal-'))
  let now = Date.now()
  const settings = { port: 0, directory, clock: () => now }
  let app
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
  app = await startLocal(settings)

  async function request(endpoint, body, cookie, status = 200, headers = {}) {
    const res = await fetch(app.url + '/api/' + endpoint, {
      method: !body ? 'GET' : endpoint === 'data' ? 'PUT' : 'POST',
      headers: {
        Origin: app.url,
        'Content-Type': 'application/json',
        'X-Fono': '1',
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body && JSON.stringify(body),
    })
    const result = await res.json()
    assert.equal(
      res.status,
      status,
      endpoint + ' • ' + res.status + ' • ' + (result.error || ''),
    )
    assert.match(res.headers.get('cache-control'), /no-store/)
    if (!res.ok) assert.equal(typeof result.error, 'string')
    if (endpoint === 'register' || endpoint === 'login')
      return {
        ...result,
        cookie: res.headers.get('set-cookie').split(';')[0],
      }
    if (endpoint.startsWith('portal/')) {
      assert.equal(res.headers.get('set-cookie'), null)
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
    }
    return result
  }

  async function register(tag) {
    const credentials = {
      email: 'portal.' + tag + '@example.invalid',
      password: randomUUID(),
      profile: {
        name: 'Profissional ' + tag,
        profession: 'Fonoaudióloga',
        crfa: 'CRFa fictício',
        office: 'Consultório ' + tag,
        logo: '',
      },
    }
    const initial = await request('register', credentials)
    let { cookie, revision } = initial
    const data = example(initial.data.profile)
    const visit = data.visits[0]
    if (tag === 'a') {
      data.importedHistory = [
        {
          id: 'historico',
          childId: visit.childId,
          date: today(),
          importedOn: today(),
          text: 'Anotação importada privada',
          author: 'Autoria antiga',
        },
      ]
      data.carePlans = [
        makeCarePlan(data, {
          childId: visit.childId,
          reviewOn: addDays(today(), 30),
          priority: 'Prioridade do PEI',
          goals: [{ goalId: visit.goals[0].id, strategy: 'Estratégia do PEI' }],
          family: 'Família no PEI',
          school: 'Escola no PEI',
          reflection: '',
        }),
      ]
    }
    visit.session.note.observation = 'Nota exclusiva da profissional'
    data.children[0].history = { speech: 'Histórico privado' }
    // As contas podem ter o mesmo identificador de visita sem compartilhar vínculos.
    visit.id = 'mesma-visita'
    visit.family.activity.title = 'Jogo de palavras ' + tag
    const save = async () => {
      const result = await request(
        'data',
        { opId: randomUUID(), revision, data },
        cookie,
      )
      revision = result.revision
    }
    await save()
    const family = (action, fields = {}, status = 200) =>
      request('family/' + action, { revision, ...fields }, cookie, status)
    return {
      email: credentials.email,
      data,
      visit,
      save,
      family,
      get revision() {
        return revision
      },
      get cookie() {
        return cookie
      },
      me: () => request('me', undefined, cookie),
      list: async () => (await family('list')).links,
      create: () => family('create', { visitId: visit.id }),
      revoke: (id) => family('revoke', { id }),
      async login() {
        const result = await request('login', credentials)
        cookie = result.cookie
        assert.equal(result.revision, revision)
      },
    }
  }

  const view = (token, status) =>
    request('portal/view', { token }, undefined, status)
  const reply = (token, comment, status) =>
    request('portal/reply', { token, comment }, undefined, status)
  const a = await register('a'),
    b = await register('b')
  const visitId = a.visit.id
  const extra = openVisit(a.data, a.data.children[1].id)
  a.data.visits.push(extra)
  await a.save()

  await t.test(
    'a página anônima tem título genérico e orienta a não indexar nem guardar a resposta',
    async () => {
      const page = await fetch(app.url + '/familia')
      if (!existsSync(new URL('../dist/index.html', import.meta.url))) {
        assert.equal(page.status, 404)
        return
      }
      assert.equal(page.status, 200)
      assert.match(page.headers.get('content-type'), /text\/html/)
      assert.match(page.headers.get('cache-control'), /no-store/)
      assert.equal(page.headers.get('referrer-policy'), 'no-referrer')
      const html = await page.text()
      assert.match(html, /<title>Atividade para casa<\/title>/)
      assert.match((page.headers.get('x-robots-tag') || '') + html, /noindex/i)
      assert.doesNotMatch(
        html,
        /Lia|Martins|Jogo de palavras|Profissional a|Histórico privado/,
      )
    },
  )

  await t.test(
    'só a profissional autenticada com revisão atual compartilha uma atividade preenchida e salva',
    async () => {
      for (const action of ['create', 'list', 'revoke']) {
        const args =
          action === 'create'
            ? { visitId }
            : action === 'revoke'
              ? { id: randomUUID() }
              : {}
        await request(
          'family/' + action,
          { revision: a.revision, ...args },
          undefined,
          401,
        )
        await a.family(action, { revision: b.revision, ...args }, 409)
        await a.family(action, { revision: undefined, ...args }, 409)
      }
      await a.family('create', { visitId: extra.id }, 400)
      await b.family('create', { visitId: extra.id }, 404)
      assert.deepEqual(await a.list(), [])
      assert.deepEqual(await b.list(), [])
    },
  )

  const created = now
  const first = await a.create()
  const expected = {
    childName: 'Lia',
    professional: a.data.profile.name,
    profession: a.data.profile.profession,
    task: structuredClone(a.visit.family.activity),
    expires: created + 7 * day,
  }
  const ownerRecord = {
    ...expected,
    id: first.id,
    visitId,
    created,
    revoked: false,
    response: null,
    respondedAt: null,
  }
  const other = await b.create()
  await t.test(
    'a resposta anônima contém só a atividade publicada, o primeiro nome, autoria, validade e confirmação',
    async () => {
      assert.match(first.token, /^[\w-]{43}$/)
      assert.notEqual(first.token, other.token)
      assert.deepEqual(first.links, [ownerRecord])
      assert.deepEqual(await a.list(), [ownerRecord])
      assert.deepEqual(await view(first.token), {
        ...expected,
        confirmed: false,
      })
      assert.equal(
        (await view(other.token)).task.title,
        b.visit.family.activity.title,
      )
      assert.equal((await a.me()).revision, a.revision)
      await request('portal/view', { token: first.token }, undefined, 403, {
        Origin: 'http://localhost:1',
      })
      await request(
        'portal/reply',
        { token: first.token, comment: '' },
        undefined,
        403,
        { 'X-Fono': '' },
      )
      assert.equal((await view(first.token)).confirmed, false)
    },
  )

  await t.test(
    'o PostgreSQL só armazena o resumo do token e filtra as linhas por consultório',
    async () => {
      const {
        rows: [record],
      } = await app.db.query('SELECT * FROM family_links WHERE id=$1', [
        first.id,
      ])
      assert.equal(record.digest, digest(first.token))
      assert.equal(JSON.stringify(record).includes(first.token), false)
      for (const [owner, link] of [
        [a, first],
        [b, other],
      ]) {
        const {
          rows: [user],
        } = await app.db.query('SELECT id FROM accounts WHERE email=$1', [
          owner.email,
        ])
        await app.db.transaction(async (tx) => {
          await asOwner(tx, user.id)
          const { rows } = await tx.query('SELECT id FROM family_links')
          assert.deepEqual(rows, [{ id: link.id }])
        })
      }
      await b.family('revoke', { id: first.id }, 404)
      assert.deepEqual(await b.list(), other.links)
      assert.equal((await view(first.token)).confirmed, false)
    },
  )

  await t.test(
    'o papel da família não recebe acesso às fichas, chaves, identificadores ou comentários',
    async () => {
      await app.db.transaction(async (tx) => {
        await tx.exec('SET LOCAL ROLE fono_portal')
        const {
          rows: [access],
        } = await tx.query(`
        SELECT has_table_privilege('clinics','SELECT') AS clinics,
          has_table_privilege('accounts','SELECT') AS accounts,
          has_column_privilege('family_links','owner','SELECT') AS owner,
          has_column_privilege('family_links','id','SELECT') AS id,
          has_column_privilege('family_links','visit_id','SELECT') AS visit,
          has_column_privilege('family_links','child_id','SELECT') AS child,
          has_column_privilege('family_links','digest','SELECT') AS digest,
          has_column_privilege('family_links','guardian_id','SELECT') AS guardian,
          has_column_privilege('family_links','guardian_name','SELECT') AS recipient,
          has_column_privilege('family_links','opened_at','SELECT') AS opened,
          has_column_privilege('family_links','response','SELECT') AS response,
          has_column_privilege('family_links','task','UPDATE') AS edit`)
        for (const [field, allowed] of Object.entries(access))
          assert.equal(allowed, false, field)
        const { rows } = await tx.query('SELECT task FROM family_links')
        assert.deepEqual(rows, [])
        await tx.query(
          "SELECT set_config('fono.family_digest',$1,true), set_config('fono.family_time',$2,true)",
          [digest(first.token), String(now)],
        )
        const onlyFirst = await tx.query('SELECT task FROM family_links')
        assert.deepEqual(onlyFirst.rows, [{ task: expected.task }])
      })
    },
  )

  await t.test(
    'Fizemos aceita confirmação vazia e atualiza um retorno sem exibir o comentário na página pública',
    async () => {
      now += 1000
      const confirmed = { ...expected, confirmed: true }
      assert.deepEqual(await reply(first.token, ''), confirmed)
      assert.deepEqual(await a.list(), [
        { ...ownerRecord, response: '', respondedAt: now },
      ])
      const comment = 'Á'.repeat(300)
      now += 1000
      assert.deepEqual(await reply(first.token, comment), confirmed)
      await reply(first.token, 'á'.repeat(301), 400)
      await reply(first.token, { title: 'inválido' }, 400)
      assert.deepEqual(await view(first.token), confirmed)
      assert.deepEqual(await a.list(), [
        { ...ownerRecord, response: comment, respondedAt: now },
      ])
      assert.deepEqual(await b.list(), other.links)
      const current = await a.me()
      assert.equal(current.revision, a.revision)
      assert.deepEqual(current.data, a.data)
    },
  )

  const comment = 'Concluímos a atividade em casa.'
  await t.test(
    'uma gravação do consultório não perde o retorno nem modifica o conteúdo de um link publicado',
    async () => {
      now += 1000
      a.data.profile.name = 'Outra identificação'
      a.data.children[0].name = 'Outro Nome'
      a.visit.family.activity.instructions = 'Instrução para o próximo envio.'
      a.visit.family.days = 3
      const previous = a.revision
      await Promise.all([reply(first.token, comment), a.save()])
      assert.deepEqual(await view(first.token), {
        ...expected,
        confirmed: true,
      })
      assert.equal((await a.list())[0].response, comment)
      await a.family('revoke', { revision: previous, id: first.id }, 409)
      await a.family('create', { revision: previous, visitId }, 409)
      assert.equal((await a.list()).length, 1)
    },
  )

  const unavailable = await view('x'.repeat(43), 404)
  async function closed(token) {
    assert.deepEqual(await view(token, 404), unavailable)
    assert.deepEqual(
      await reply(token, 'Tentativa depois do encerramento', 404),
      unavailable,
    )
  }
  await t.test(
    'um link inválido não revela a criança nem a atividade',
    async () => {
      assert.deepEqual(Object.keys(unavailable), ['error'])
      assert.doesNotMatch(
        unavailable.error,
        /Lia|Martins|Jogo de palavras|Profissional a/,
      )
      await closed('incompleto')
    },
  )

  now += 1000
  const replacement = await a.create()
  await t.test(
    'renovar troca o acesso da sessão e mantém o retorno anterior, sem afetar a outra conta',
    async () => {
      assert.notEqual(replacement.token, first.token)
      assert.equal(replacement.links[0].id, replacement.id)
      assert.equal(replacement.links[0].expires, now + 3 * day)
      assert.equal(replacement.links[0].response, null)
      assert.equal(replacement.links[1].revoked, true)
      assert.equal(replacement.links[1].response, comment)
      assert.deepEqual(await a.list(), replacement.links)
      await closed(first.token)
      const reopened = await view(replacement.token)
      assert.equal(reopened.childName, 'Outro')
      assert.equal(reopened.professional, a.data.profile.name)
      assert.deepEqual(reopened.task, a.visit.family.activity)
      assert.equal((await view(other.token)).confirmed, false)
    },
  )

  await t.test(
    'o ZIP preserva o histórico apenas da titular, sem tokens nem seus hashes',
    async () => {
      for (const owner of [a, b]) {
        const response = await fetch(app.url + '/api/export', {
          headers: {
            Cookie: owner.cookie,
            'X-Fono-Revision': String(owner.revision),
          },
        })
        assert.equal(response.status, 200)
        const files = unzipSync(new Uint8Array(await response.arrayBuffer()))
        assert.deepEqual(Object.keys(files).sort(), [
          'consultorio.json',
          'familia.json',
          ...(owner === a
            ? ['planos/1_' + documentName(a.data.carePlans[0])]
            : []),
        ])
        assert.doesNotMatch(
          strFromU8(files['familia.json']),
          /carePlans|PEI|Anotação importada privada|importedHistory/,
        )
        assert.deepEqual(JSON.parse(strFromU8(files['familia.json'])), {
          links: await owner.list(),
        })
        assert.deepEqual(
          JSON.parse(strFromU8(files['consultorio.json'])),
          owner.data,
        )
        const content = Object.values(files)
          .map((bytes) => strFromU8(bytes))
          .join('')
        for (const link of [first, replacement, other]) {
          assert.equal(content.includes(link.token), false)
          assert.equal(content.includes(digest(link.token)), false)
        }
      }
    },
  )

  await t.test(
    'a atualização de um banco da versão 0.7 preserva os links existentes',
    async () => {
      // Somente nesta cópia temporária, reproduzir o esquema de links anterior.
      await app.db.exec(`
        DROP TRIGGER IF EXISTS on_first_opening ON family_links;
        DROP INDEX IF EXISTS family_active_recipient;
        ALTER TABLE family_links
          DROP COLUMN IF EXISTS guardian_name,
          DROP COLUMN IF EXISTS guardian_id,
          DROP COLUMN IF EXISTS opened_at;
        CREATE UNIQUE INDEX IF NOT EXISTS family_per_visit
          ON family_links(owner, visit_id) WHERE NOT revoked;
      `)
      await app.close()
      app = await startLocal(settings)
      assert.deepEqual(await a.list(), replacement.links)
      assert.equal((await view(replacement.token)).confirmed, false)
      assert.deepEqual(await a.list(), replacement.links)
    },
  )

  await t.test(
    'reiniciar o servidor conserva os retornos e os acessos ativos e revogados',
    async () => {
      await app.close()
      app = await startLocal(settings)
      assert.deepEqual(await a.list(), replacement.links)
      assert.equal((await view(replacement.token)).confirmed, false)
      await closed(first.token)
      await reply(replacement.token, '')
      const revoked = await a.revoke(replacement.id)
      assert.equal(revoked.links[0].revoked, true)
      assert.equal(revoked.links[0].response, '')
      await closed(replacement.token)
      assert.deepEqual(await a.list(), revoked.links)
    },
  )

  await t.test(
    'retirar o consentimento invalida o link mesmo após um novo consentimento',
    async () => {
      now += 1000
      const current = await a.create()
      const child = a.data.children[0]
      const consent = child.consent
      child.consent = null
      await a.save()
      await closed(current.token)
      await a.family('create', { visitId }, 400)
      child.consent = consent
      await a.save()
      await closed(current.token)
      assert.equal((await a.list())[0].revoked, true)
    },
  )

  await t.test(
    'revogar antes da confirmação não interfere no acesso de outra criança da mesma profissional',
    async () => {
      now += 1000
      const old = await a.create()
      extra.family.activity = {
        title: 'Jogo da memória',
        instructions: 'Virem duas cartas por vez.',
        frequency: 'Nesta semana',
      }
      await a.save()
      now += 1000
      const second = await a.family('create', { visitId: extra.id })
      assert.equal((await view(old.token)).childName, 'Outro')
      assert.equal((await view(second.token)).childName, 'Caio')
      const revoked = await a.revoke(second.id)
      assert.equal(revoked.links[0].revoked, true)
      assert.equal(revoked.links[0].response, null)
      await closed(second.token)
      assert.equal((await view(old.token)).confirmed, false)
    },
  )

  await t.test(
    'a validade de um dia termina no instante exato e a resposta anterior fica na ficha',
    async () => {
      a.visit.family.days = 1
      await a.save()
      now += 1000
      const short = await a.create()
      assert.equal(short.links[0].expires, now + day)
      now += day - 1
      await reply(short.token, 'No prazo')
      now++
      await closed(short.token)
      await a.login()
      assert.equal((await a.list())[0].response, 'No prazo')
      assert.equal((await view(other.token)).confirmed, false)
    },
  )

  await t.test(
    'duas emissões simultâneas deixam um só acesso ativo para a visita',
    async () => {
      a.visit.family.days = 14
      await a.save()
      const pair = await Promise.all([a.create(), a.create()])
      const list = await a.list()
      const recent = list.filter((link) =>
        pair.some(({ id }) => link.id === id),
      )
      assert.equal(recent.length, 2)
      assert.equal(recent[0].revoked, false)
      assert.equal(recent.filter((link) => !link.revoked).length, 1)
      for (const { id, token } of pair) {
        const link = recent.find((link) => link.id === id)
        if (link.revoked) await closed(token)
        else assert.equal((await view(token)).expires, now + 14 * day)
      }
    },
  )

  await t.test(
    'resumo só é compartilhado após finalização e revisão, sem expor a biblioteca',
    async () => {
      const approved = {
        visitId,
        summary: 'Brincamos juntos.',
        summaryReviewed: true,
      }
      await a.family('create', approved, 400)
      const completed = updateVisit(a.data, {
        ...a.visit,
        session: { ...a.visit.session, closed: Date.now() },
      })
      Object.assign(a.data, completed)
      const activity = completed.visits[0].family.activity
      activity.summary = 'Rascunho fora da revisão'
      a.data.activityTemplates = [
        {
          id: 'exemplo',
          title: 'Modelo privado',
          instructions: 'Instruções',
          frequency: 'À tarde',
        },
      ]
      await a.save()
      assert.deepEqual(
        (await a.me()).data.activityTemplates,
        a.data.activityTemplates,
      )
      await b.login()
      const secondAccount = (await b.me()).data
      assert.equal(secondAccount.activityTemplates, undefined)
      assert.equal(secondAccount.importedHistory, undefined)
      await a.family('create', { visitId, summary: approved.summary }, 400)
      for (const summary of ['', '  ', true, 'a'.repeat(701)]) {
        await a.family('create', { ...approved, summary }, 400)
      }
      const { token } = await a.family('create', approved)
      const page = await view(token)
      assert.deepEqual(page.task, { ...activity, summary: approved.summary })
      assert.doesNotMatch(
        JSON.stringify(page),
        /Modelo privado|Rascunho|Nota exclusiva|Histórico privado|PEI|carePlans|Anotação importada privada|importedHistory/,
      )
      a.data.activityTemplates[0].title = 'Outro modelo'
      activity.title = 'Nova versão'
      await a.save()
      assert.deepEqual((await view(token)).task, page.task)
      assert.deepEqual((await reply(token, 'Conseguimos')).task, page.task)
      const next = await a.create()
      await closed(token)
      assert.equal((await view(next.token)).task.summary, undefined)
    },
  )

  const child = a.data.children[0]
  const [primary, secondary] = child.guardians
  const guardianIds = [primary.id, secondary.id]
  const batch = () => a.family('create', { visitId, guardianIds })

  await t.test(
    'a emissão confere o conjunto de responsáveis antes de alterar os acessos existentes',
    async () => {
      now += 61000
      const original = await a.create()
      await request(
        'family/create',
        { revision: a.revision, visitId, guardianIds },
        undefined,
        401,
      )
      await a.family(
        'create',
        { revision: b.revision, visitId, guardianIds },
        409,
      )
      for (const invalid of [
        [],
        null,
        primary.id,
        {},
        [null],
        [1],
        [''],
        [primary],
        [primary.id, primary.id],
        [primary.id, a.data.children[1].guardians[0].id],
        [b.data.children[0].guardians[0].id],
      ])
        await a.family('create', { visitId, guardianIds: invalid }, 400)
      await b.family('create', { visitId, guardianIds }, 400)
      assert.deepEqual(await a.list(), original.links)
      assert.equal((await view(original.token)).confirmed, false)
      assert.deepEqual(await a.list(), original.links)
    },
  )

  await t.test(
    'cada responsável tem um acesso próprio, primeira abertura e retorno independentes',
    async () => {
      const old = (await a.list())[0]
      const otherAccount = await b.list()
      const revision = a.revision
      const { issued, links } = await batch()
      assert.equal(issued.length, 2)
      assert.equal(links.find((l) => l.id === old.id).revoked, true)
      const [one, two] = issued
      assert.notEqual(one.token, two.token)
      assert.notEqual(one.id, two.id)
      const current = links.filter((l) => !l.revoked && l.visitId === visitId)
      assert.deepEqual(
        current.map((l) => l.id),
        issued.map((i) => i.id),
      )
      assert.deepEqual(
        current.map((l) => l.guardianId),
        guardianIds,
      )
      assert.deepEqual(
        current.map((l) => l.guardianName),
        [primary.name, secondary.name],
      )
      assert.deepEqual(
        current.map((l) => l.openedAt),
        [null, null],
      )
      assert.deepEqual(current[0].task, current[1].task)
      await b.family('revoke', { id: one.id }, 404)
      await reply(one.token, 'x'.repeat(301), 400)
      assert.deepEqual(await a.list(), links)

      const { childName, professional, profession, task, expires } = current[0]
      const visible = {
        childName,
        professional,
        profession,
        task,
        expires,
        confirmed: false,
      }
      now += 1000
      const firstOpen = now
      assert.deepEqual(await view(one.token), visible)
      now += 1000
      assert.deepEqual(await view(one.token), visible)
      const state = async (id) => (await a.list()).find((l) => l.id === id)
      assert.equal((await state(one.id)).openedAt, firstOpen)
      assert.equal((await state(two.id)).openedAt, null)
      assert.deepEqual(await reply(one.token, 'Primeiro retorno'), {
        ...visible,
        confirmed: true,
      })
      now += 1000
      assert.deepEqual(await reply(two.token, ''), {
        ...visible,
        confirmed: true,
      })
      assert.equal((await state(two.id)).openedAt, now)
      assert.equal((await state(two.id)).response, '')
      assert.equal((await state(one.id)).openedAt, firstOpen)
      assert.equal((await state(one.id)).response, 'Primeiro retorno')
      assert.equal((await a.me()).revision, revision)
      assert.deepEqual(await b.list(), otherAccount)

      await a.revoke(one.id)
      await closed(one.token)
      assert.equal((await state(one.id)).response, 'Primeiro retorno')
      assert.equal((await view(two.token)).confirmed, true)
      const response = await fetch(app.url + '/api/export', {
        headers: { Cookie: a.cookie },
      })
      assert.equal(response.status, 200)
      const archive = unzipSync(new Uint8Array(await response.arrayBuffer()))
      const content = strFromU8(archive['familia.json'])
      assert.deepEqual(JSON.parse(content), { links: await a.list() })
      for (const { token } of issued) {
        assert.equal(content.includes(token), false)
        assert.equal(content.includes(digest(token)), false)
      }
      const before = await a.list()
      await app.close()
      app = await startLocal(settings)
      assert.deepEqual(await a.list(), before)
      const replacement = await a.family('create', {
        visitId,
        guardianIds: [primary.id],
      })
      assert.equal(replacement.issued.length, 1)
      await closed(two.token)
      await a.create()
      await closed(replacement.issued[0].token)
    },
  )

  await t.test(
    'os acessos mantêm os anexos da atividade salva quando o rascunho muda',
    async () => {
      // Cabeçalhos sintéticos sem imagem de criança ou gravação de voz.
      const media = {
        image:
          'data:image/jpeg;base64,' +
          btoa('\xff\xd8\xff\xe0' + '\0'.repeat(64) + '\xff\xd9'),
        description: 'Uma bola azul',
        audio:
          'data:audio/wav;base64,' +
          btoa('RIFF\0\0\0\0WAVE' + '\0'.repeat(9000)),
      }
      const activity = a.data.visits[0].family.activity
      for (const invalid of [
        { ...media, guardianId: primary.id },
        { ...media, image: 'https://example.invalid/foto.jpg' },
        { ...media, description: '' },
      ]) {
        activity.media = invalid
        await request(
          'data',
          { opId: randomUUID(), revision: a.revision, data: a.data },
          a.cookie,
          400,
        )
      }
      activity.media = media
      await a.save()
      const summary = 'Fizemos uma atividade.'
      const { issued } = await a.family('create', {
        visitId,
        guardianIds,
        summary,
        summaryReviewed: true,
        media: { audio: 'https://example.invalid/ignorado' },
      })
      delete activity.media
      await a.save()
      for (const { token } of issued) {
        const page = await view(token)
        assert.deepEqual(page.task, { ...activity, media, summary })
      }
      const next = await batch()
      assert.equal((await view(next.issued[0].token)).task.media, undefined)
    },
  )

  await t.test(
    'a troca do cadastro preserva o nome de emissão e exclui apenas o acesso do contato removido',
    async () => {
      const {
        issued: [one, two],
      } = await batch()
      const name = secondary.name
      secondary.name = 'Outro nome'
      await a.save()
      assert.equal(
        (await a.list()).find((l) => l.id === two.id).guardianName,
        name,
      )
      child.guardians = [primary]
      await a.save()
      await closed(two.token)
      assert.equal((await view(one.token)).confirmed, false)
      child.guardians = [primary, secondary]
      await a.save()
      await closed(two.token)
      const { issued } = await batch()
      const consent = child.consent
      child.consent = null
      await a.save()
      for (const { token } of issued) await closed(token)
      child.consent = consent
      await a.save()
      for (const { token } of issued) await closed(token)
    },
  )

  await t.test(
    'lotes concorrentes não se misturam e o prazo limita também o registro de abertura',
    async () => {
      now += 61000
      const pair = await Promise.all([batch(), batch()])
      const all = await a.list()
      const active = all.filter((l) => l.visitId === visitId && !l.revoked)
      assert.deepEqual(
        active.map((l) => l.guardianId),
        guardianIds,
      )
      const latest = pair.find(({ issued }) => issued[0].id === active[0].id)
      assert.equal(latest.issued[1].id, active[1].id)
      for (const { token } of pair.find((p) => p !== latest).issued)
        await closed(token)
      now = active[0].expires - 1
      await view(latest.issued[0].token)
      now++
      for (const { token } of latest.issued) await closed(token)
      await a.login()
      const after = await a.list()
      assert.equal(after.find((l) => l.id === active[0].id).openedAt, now - 1)
      assert.equal(after.find((l) => l.id === active[1].id).openedAt, null)
    },
  )

  await t.test(
    'o limite de consultas públicas não bloqueia a profissional e cessa após a janela',
    async () => {
      now += 61000
      for (let i = 0; i < 60; i++) await view('x'.repeat(43), 404)
      await view('x'.repeat(43), 429)
      assert.ok((await a.list()).length > 0)
      now += 61000
      await view('x'.repeat(43), 404)
    },
  )
})
