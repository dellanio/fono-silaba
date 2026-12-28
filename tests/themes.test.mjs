import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  applyTheme,
  chooseTheme,
  readTheme,
  subscribeTheme,
  themes,
} from '../src/themes.ts'

function browser(t) {
  const tab = new EventTarget()
  const values = new Map()
  const dataset = {}
  const localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
  tab.localStorage = localStorage
  globalThis.window = tab
  globalThis.document = { documentElement: { dataset } }
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
  })
  const notify = (key, newValue) =>
    tab.dispatchEvent(
      Object.assign(new Event('storage'), {
        key,
        newValue,
        storageArea: localStorage,
      }),
    )
  return { values, dataset, localStorage, notify }
}

test('a preferência local é independente dos dados da clínica e sobrevive à recarga', (t) => {
  const { dataset, values } = browser(t)
  values.set('consultorio', 'dados de exemplo')
  applyTheme()
  assert.equal(dataset.theme, 'menta')
  chooseTheme('lavanda')
  assert.equal(dataset.theme, 'lavanda')
  assert.equal(values.get('consultorio'), 'dados de exemplo')
  const key = [...values.keys()].find((k) => k !== 'consultorio')
  assert.equal(values.get(key), 'lavanda')
  dataset.theme = ''
  applyTheme()
  assert.equal(dataset.theme, 'lavanda')
  values.set(key, 'desconhecido')
  applyTheme()
  assert.equal(dataset.theme, 'menta')
})

test('mudanças locais e de outras abas atualizam os seletores, sem regravar eventos externos', (t) => {
  const { values, dataset, notify } = browser(t)
  applyTheme()
  applyTheme()
  const a = [],
    b = []
  const stop = subscribeTheme(() => a.push(readTheme().id))
  const stopB = subscribeTheme(() => b.push(readTheme().id))
  t.after(stopB)
  chooseTheme('pessego')
  const key = [...values.keys()][0]
  notify('outro', 'lavanda')
  assert.equal(dataset.theme, 'pessego')
  notify(key, 'lavanda')
  assert.equal(dataset.theme, 'lavanda')
  assert.equal(values.get(key), 'pessego')
  stop()
  notify(key, null)
  assert.equal(dataset.theme, 'menta')
  notify(key, 'pessego')
  notify(null, null)
  assert.deepEqual(a, ['pessego', 'lavanda'])
  assert.deepEqual(b, ['pessego', 'lavanda', 'menta', 'pessego', 'menta'])
})

test('a escolha continua funcional em memória quando o navegador bloqueia o armazenamento', (t) => {
  const { localStorage, dataset } = browser(t)
  localStorage.getItem = localStorage.setItem = () => {
    throw Error('indisponível')
  }
  applyTheme()
  assert.equal(dataset.theme, 'menta')
  chooseTheme('pessego')
  assert.equal(dataset.theme, 'pessego')
  assert.equal(readTheme().persisted, false)
  chooseTheme('lavanda')
  assert.equal(dataset.theme, 'lavanda')
})

test('os dois seletores têm grupos independentes, opção ativa e botões nomeados', async (t) => {
  const compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => compiler.close())
  const { ThemePicker } = await compiler.ssrLoadModule('/src/Themes.tsx')
  const html = renderToStaticMarkup(
    createElement(
      'main',
      null,
      createElement(ThemePicker, { compact: true }),
      createElement(ThemePicker),
    ),
  )
  assert.deepEqual(
    themes.map((t) => t.id),
    ['menta', 'lavanda', 'pessego'],
  )
  for (const label of ['Jardim de menta', 'Céu de lavanda', 'Sol de pêssego']) {
    assert.equal(html.split(label).length - 1, 2)
  }
  const radios = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map(
    (m) => m[0],
  )
  assert.equal(radios.length, 6)
  assert.equal(new Set(radios.map((r) => r.match(/name="([^"]+)"/)[1])).size, 2)
  assert.equal(radios.filter((r) => r.includes('checked=""')).length, 2)
  assert.match(html, /aria-label="Aparência"/)
  assert.match(html, /aria-haspopup="dialog"/)
  assert.match(html, /aria-label="Fechar/)
})
