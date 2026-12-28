import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('editor não ativa o microfone no carregamento nem submete o formulário pai', async (t) => {
  const compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => compiler.close())
  const { MediaEditor, MediaPreview } = await compiler.ssrLoadModule(
    '/src/ActivityMedia.tsx',
  )
  const render = (c, props) => renderToStaticMarkup(createElement(c, props))
  const editor = render(MediaEditor, { onChange: assert.fail })
  assert.doesNotMatch(editor, /<form|<audio|<img|type="submit"|capture=/)
  assert.match(editor, /image\/jpeg,image\/png,image\/webp/)
  assert.match(editor, /audio\/mpeg/)
  assert.match(editor, /crianças/)
  assert.equal((editor.match(/<input type="file"/g) ?? []).length, 2)
  for (const tag of editor.match(/<button[^>]*>/g))
    assert.match(tag, /type="button"/)
  assert.equal(render(MediaPreview, {}), '')
  const value = {
    image: 'data:image/jpeg;base64,/9j/2Q==',
    description: 'Uma bola <azul>',
    audio: 'data:audio/wav;base64,UklGRgAAAABXQVZF',
  }
  const preview = render(MediaPreview, { value })
  assert.match(preview, /alt="Uma bola &lt;azul&gt;"/)
  assert.match(preview, /<audio[^>]*controls=""/)
  assert.match(preview, /preload="none"/)
  assert.doesNotMatch(preview, /autoplay|<button|<input|Remover|Editar/i)
  const saved = render(MediaEditor, {
    value,
    disabled: true,
    onChange: assert.fail,
  })
  assert.match(saved, /Remover imagem/)
  assert.match(saved, /Remover áudio/)
  for (const tag of saved.match(/<button[^>]*>/g))
    assert.match(tag, /disabled=""/)
})

test('o microfone fecha ao concluir, ao cancelar e mesmo quando a permissão chega tarde', async (t) => {
  const compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => compiler.close())
  const { recordVoice } = await compiler.ssrLoadModule('/src/ActivityMedia.tsx')
  let released = 0
  let starts = 0
  const stream = { getTracks: () => [{ stop: () => released++ }] }
  const microphone = {
    async getUserMedia(options) {
      assert.deepEqual(options, { audio: true })
      return stream
    },
  }
  class Recorder {
    constructor(input) {
      assert.equal(input, stream)
    }
    start() {
      starts++
      this.state = 'recording'
    }
    stop() {
      this.state = 'inactive'
      queueMicrotask(() => {
        this.ondataavailable({ data: new Blob(['test']) })
        this.onstop()
      })
    }
  }
  for (const [object, key, value] of [
    [navigator, 'mediaDevices', microphone],
    [globalThis, 'MediaRecorder', Recorder],
  ]) {
    const previous = Object.getOwnPropertyDescriptor(object, key)
    Object.defineProperty(object, key, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(object, key, previous)
      else delete object[key]
    })
  }
  const type = 'audio/webm'
  const audio = await recordVoice(type, new AbortController().signal, (stop) =>
    stop(),
  )
  assert.equal(audio.type, type)
  assert.equal(await audio.text(), 'test')
  assert.equal(released, 1)
  const cancel = new AbortController()
  await assert.rejects(
    recordVoice(type, cancel.signal, () => cancel.abort()),
    { name: 'AbortError' },
  )
  assert.equal(released, 2)
  const late = new AbortController()
  const pending = recordVoice(type, late.signal, assert.fail)
  late.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(released, 3)
  assert.equal(starts, 2)
})
