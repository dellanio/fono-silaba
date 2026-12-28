import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { themes } from '../src/themes.ts'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
function luminance(hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

for (const { id, name, colors } of themes)
  test(name + ' mantém os contrastes de leitura, campos e ações', () => {
    const vars = Object.fromEntries(
      [
        ...css
          .split("[data-theme='" + id + "'] {")[1]
          .split('}')[0]
          .matchAll(/--([\w-]+): (#[a-fA-F0-9]{6});/g),
      ].map(([, k, v]) => [k, v]),
    )
    assert.deepEqual(
      [vars['sage-panel-mid'], vars['accent-warm-soft'], vars.petal],
      [...colors],
    )
    const check = (a, b, ref = 4.5) => {
      const ratio = (luminance(vars[b]) + 0.05) / (luminance(vars[a]) + 0.05)
      assert.ok(ratio >= ref, [a, b, ratio].join(' '))
    }
    for (const side of [
      'surface',
      'app-bg',
      'surface-soft',
      'sage-panel-top',
      'sage-panel-mid',
      'sage-light',
      'accent-warm-soft',
      'petal',
    ]) {
      check('ink', side)
      check('ink-muted', side)
      check('sage-dark', side, 3)
    }
    check('field-border', 'surface', 3)
    check('field-border', 'app-bg', 3)
    check('sage-dark', 'surface')
  })
