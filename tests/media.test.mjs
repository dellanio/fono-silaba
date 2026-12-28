import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  audioLimit,
  descriptionLimit,
  imageLimit,
  validMedia,
} from '../src/media.ts'
import { forFamily } from '../src/domain.ts'
import {
  hasActivityText,
  saveTemplate,
  searchTemplates,
  validateTemplates,
} from '../src/activityLibrary.ts'
import { publicActivity, sharedTask } from '../src/portal.ts'

const url = (type, payload) =>
  'data:' + type + ';base64,' + Buffer.from(payload).toString('base64')

// Dados binários mínimos para exercitar os cabeçalhos. Não são gravações.
function jpeg(length) {
  const bytes = Buffer.alloc(length)
  bytes.set([0xff, 0xd8, 0xff, 0xe0])
  bytes.set([0xff, 0xd9], length - 2)
  return url('image/jpeg', bytes)
}

function wav(length) {
  const bytes = Buffer.alloc(length)
  bytes.write('RIFF')
  bytes.writeUInt32LE(length - 8, 4)
  bytes.write('WAVE', 8)
  return url('audio/wav', bytes)
}

const picture = { image: jpeg(20), description: 'Um pássaro amarelo.' }
const audio = wav(44)
const media = { ...picture, audio }
const text = {
  title: 'Em dupla',
  instructions: 'Alternem quem escolhe uma cor.',
  frequency: 'Uma vez',
}
const template = { id: 'modelo', ...text, media }

test('imagem exige descrição e o tamanho é contado após decodificar base64', () => {
  assert.equal(imageLimit, 120 * 1024)
  assert.equal(audioLimit, 220 * 1024)
  assert.equal(descriptionLimit, 160)
  assert.ok(validMedia(picture))
  assert.ok(validMedia({ audio }))
  assert.ok(
    validMedia({
      image: jpeg(imageLimit),
      description: 'x'.repeat(descriptionLimit),
      audio: wav(audioLimit),
    }),
  )
  assert.equal(validMedia({ ...picture, image: jpeg(imageLimit + 1) }), false)
  assert.equal(validMedia({ audio: wav(audioLimit + 1) }), false)
  assert.equal(validMedia({ ...picture, description: 'x'.repeat(161) }), false)
})

test('reconhece as assinaturas de áudio e recusa MIME incompatível', () => {
  for (const [type, bytes] of [
    ['audio/webm', [0x1a, 0x45, 0xdf, 0xa3]],
    ['audio/ogg', 'OggS'],
    ['audio/mp4', '\0\0\0\x18ftypM4A '],
    ['audio/mpeg', 'ID3'],
    ['audio/mpeg', [0xff, 0xfb, 0x90, 0x64]],
  ]) {
    const content = Buffer.concat([Buffer.from(bytes), Buffer.alloc(36)])
    assert.ok(validMedia({ audio: url(type, content) }), type)
    assert.equal(validMedia({ audio: url('audio/wav', content) }), false)
  }
  assert.equal(validMedia({ audio: url('audio/wav', 'RIFF1234WEBP') }), false)
})

test('recusa URLs remotas, HTML, SVG, base64 incorreto e dados adicionais', () => {
  for (const invalid of [
    undefined,
    null,
    false,
    '',
    2,
    [],
    {},
    { image: picture.image },
    { description: picture.description },
    { description: '', audio },
    { ...picture, description: '  ' },
    { ...picture, description: 'a\0b' },
    { ...picture, audio: undefined },
    { ...picture, childId: 'privado' },
    { ...picture, image: 'https://example.invalid/img.jpg' },
    { audio: 'blob:https://example.invalid/arquivo' },
    { audio: 'https://example.invalid/audio.mp3' },
    { audio: url('audio/webm', '<html>') },
    { ...picture, image: url('image/svg+xml', '<svg />') },
    { ...picture, image: url('image/jpeg', '<svg />') },
    { ...picture, image: url('image/jpeg', '<html>') },
    { ...picture, image: picture.image.slice(0, -4) },
    { ...picture, image: picture.image.replace('jpeg', 'png') },
    { audio: audio.replace('base64,', 'base64,    ') },
    { audio: audio.replace('base64,', 'base64,====') },
    { audio: audio.slice(0, -1) },
    { audio: audio + '====' },
    { audio: url('audio/mpeg', 'ID3a').replace(/Q==$/, 'R==') },
  ])
    assert.equal(validMedia(invalid), false)
})

test('o modelo e o link conservam cópias independentes dos anexos aprovados', () => {
  const mine = saveTemplate([], { ...template, childId: 'privado' }, true)
  validateTemplates(mine)
  assert.deepEqual(mine, [template])
  assert.notEqual(mine[0].media, template.media)
  assert.deepEqual(searchTemplates(mine, 'PASSARO'), mine)
  assert.deepEqual(searchTemplates(mine, 'base64'), [])
  assert.ok(
    hasActivityText({ title: '', instructions: '', frequency: '', media }),
  )
  const activity = forFamily(mine[0])
  const task = sharedTask(activity, 'Resumo')
  const page = publicActivity({ task, response: null })
  assert.deepEqual(page.task, { ...text, media, summary: 'Resumo' })
  activity.media.description = 'Outro texto'
  assert.deepEqual(task.media, media)
  assert.deepEqual(mine[0].media, media)
  page.task.media.audio = ''
  assert.equal(task.media.audio, audio)
  const [removed] = saveTemplate(mine, { ...mine[0], media: undefined }, true)
  assert.deepEqual(removed, { id: 'modelo', ...text })
  assert.equal(Object.hasOwn(removed, 'media'), false)
  assert.deepEqual(task.media, media)
})

test('nenhum campo inesperado na mídia pode chegar à família ou à biblioteca', () => {
  for (const bad of [
    null,
    { ...media, comment: 'privado' },
    { audio: 'link' },
  ]) {
    const source = { ...template, media: bad }
    assert.deepEqual(forFamily(source), text)
    assert.deepEqual(
      publicActivity({ task: source, response: null }).task,
      text,
    )
    assert.throws(() => validateTemplates([source]))
    assert.throws(() => saveTemplate([], source, true))
  }
  assert.throws(() => validateTemplates([{ ...template, childId: 'privado' }]))
  assert.throws(() => validateTemplates([{ ...template, media: undefined }]))
})
