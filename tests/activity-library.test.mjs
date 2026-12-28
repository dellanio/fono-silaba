import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import {
  examples,
  hasActivityText,
  saveTemplate,
  searchTemplates,
  validateTemplates,
} from '../src/activityLibrary.ts'
import { forFamily } from '../src/domain.ts'
import { example, validateClinic } from '../src/clinic.ts'

const activity = {
  title: 'Desenho em dupla',
  instructions: 'Escolham uma cor.\nFaçam um desenho juntos.',
  frequency: 'Nas férias',
}
const template = { id: 'modelo_1', ...activity }

test('biblioteca ausente em dados antigos e limites do formulário são válidos', () => {
  validateTemplates(undefined)
  validateTemplates([])
  validateTemplates([
    {
      id: 'a'.repeat(64),
      title: 't'.repeat(90),
      instructions: 'i'.repeat(1200),
      frequency: 'f'.repeat(100),
    },
  ])
})

test('recusa campos privados, dados inválidos e identificadores repetidos ou reservados', () => {
  for (const items of [
    null,
    false,
    '[]',
    {},
    [null],
    [42],
    [[]],
    new Array(1),
    [template, { ...template }],
    [examples[0]],
    ...[
      { id: '' },
      { id: 1 },
      { id: 'a/b' },
      { id: 'a'.repeat(65) },
      { title: ' ' },
      { title: 't'.repeat(91) },
      { title: [] },
      { instructions: null },
      { instructions: 'i'.repeat(1201) },
      { frequency: '\n' },
      { frequency: 'f'.repeat(101) },
      { childId: 'ficha' },
      { summary: 'privado' },
      { comment: 'privado' },
    ].map((change) => [{ ...template, ...change }]),
  ]) {
    assert.throws(() => validateTemplates(items), /[Bb]iblioteca|modelo/)
  }
})

test('a validação do consultório bloqueia vínculos com a ficha e permite excluir modelos', () => {
  const clinic = example()
  const saved = { ...clinic, activityTemplates: [template] }
  validateClinic(saved, clinic)
  validateClinic({ ...saved, activityTemplates: [] }, saved)
  const linked = { ...template, childId: clinic.children[0].id }
  assert.throws(
    () => validateClinic({ ...clinic, activityTemplates: [linked] }, clinic),
    /modelo de atividade/,
  )
})

test('salvar e editar exigem revisão e mantêm independentes os textos da família', () => {
  const input = {
    ...template,
    childId: 'ficha',
    summary: 'privado',
    comment: 'privado',
  }
  assert.throws(() => saveTemplate([], input, false), /Revise/)
  const mine = saveTemplate([], input, true)
  assert.deepEqual(mine, [template])
  const sent = forFamily(mine[0])
  const changed = { ...mine[0], title: 'Meu desenho' }
  assert.throws(() => saveTemplate(mine, changed, false), /Revise/)
  const afterEdit = saveTemplate(mine, changed, true)
  assert.deepEqual(afterEdit, [changed])
  assert.deepEqual(mine, [template])
  assert.deepEqual(sent, activity)
  sent.instructions = 'Instrução individual'
  assert.equal(afterEdit[0].instructions, activity.instructions)
})

test('a busca ignora acentos e maiúsculas nos três campos e preserva a ordem', () => {
  assert.ok(examples.length >= 4)
  assert.equal(new Set(examples.map((e) => e.id)).size, examples.length)
  for (const item of examples) validateTemplates([{ ...item, id: 'copia' }])
  for (const query of ['  dUPLA ', 'facam', 'ferias', '']) {
    assert.deepEqual(searchTemplates([template], query), [template])
  }
  assert.deepEqual(searchTemplates(examples, ''), examples)
  assert.deepEqual(searchTemplates(examples, 'não existe'), [])
})

test('qualquer campo preenchido exige confirmar a substituição', () => {
  const empty = { title: '', instructions: '  ', frequency: '' }
  assert.equal(hasActivityText(empty), false)
  for (const field of Object.keys(empty)) {
    assert.equal(hasActivityText({ ...empty, [field]: 'novo' }), true)
  }
})

test('biblioteca nomeada, separada da sessão, permite editar só os modelos próprios', async (t) => {
  const compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => compiler.close())
  const { default: ActivityLibrary, LibraryDialog } =
    await compiler.ssrLoadModule('/src/ActivityLibrary.tsx')
  const props = {
    current: { ...activity, instructions: 'Instrução individual da criança' },
    templates: [template],
  }
  const trigger = renderToStaticMarkup(
    createElement(ActivityLibrary, { ...props, disabled: true }),
  )
  assert.match(trigger, /type="button"/)
  assert.match(trigger, /aria-haspopup="dialog"/)
  assert.match(trigger, /disabled=""/)
  const html = renderToStaticMarkup(createElement(LibraryDialog, props))
  assert.match(html, /<dialog[^>]+aria-labelledby=/)
  assert.match(html, /Buscar modelos/)
  assert.doesNotMatch(html, /Instrução individual/)
  assert.doesNotMatch(html, /<img|<audio/)
  const media = {
    image:
      'data:image/jpeg;base64,' +
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]).toString('base64'),
    description: 'Exemplo de cor',
    audio:
      'data:audio/wav;base64,' +
      Buffer.from('RIFF1234WAVEfmt ').toString('base64'),
  }
  const preview = renderToStaticMarkup(
    createElement(LibraryDialog, {
      ...props,
      current: {
        ...props.current,
        media: { ...media, description: 'Descrição particular' },
      },
      templates: [{ ...template, media }],
    }),
  )
  assert.match(preview, /alt="Exemplo de cor"/)
  assert.match(preview, /<audio[^>]+controls/)
  assert.doesNotMatch(preview, /Descrição particular|autoPlay/i)
  assert.equal(html.match(/aria-label="Editar /g).length, 1)
  assert.equal(html.match(/aria-label="Excluir /g).length, 1)
  assert.equal(
    html.match(/aria-label="Usar modelo /g).length,
    examples.length + 1,
  )
})
