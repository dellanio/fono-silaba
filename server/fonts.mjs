import { readFileSync } from 'node:fs'
const font = (weight) =>
  readFileSync(
    new URL('../src/fonts/Manrope-' + weight + '.ttf', import.meta.url),
  )
export const fonts = { regular: font(450), bold: font(700) }
