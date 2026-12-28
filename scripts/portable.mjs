import { build } from 'vite'
import fs from 'node:fs'
const read = (p) => fs.readFileSync(p, 'utf8')
// O servidor gera os PDFs na própria API. Só a prévia inclui a biblioteca de PDF e as fontes de impressão no navegador.
const { output } = await build({
  mode: 'portable',
  build: {
    write: false,
    rolldownOptions: { output: { codeSplitting: false } },
    chunkSizeWarningLimit: 2000,
  },
})
const js = output.filter((f) => f.type === 'chunk')
const css = output.filter((f) => f.fileName.endsWith('.css'))
const html = output.find((f) => f.fileName === 'index.html')
if (css.length !== 1 || js.length !== 1 || !html)
  throw Error('A demonstração precisa de um bundle único')
const styles = String(css[0].source),
  code = js[0].code
const licenses = [
  'src/fonts/OFL.txt',
  ...[
    'pdf-lib/LICENSE.md',
    '@pdf-lib/standard-fonts/LICENSE.md',
    '@pdf-lib/upng/LICENSE',
    'pako/LICENSE',
    'fflate/LICENSE',
    'pdf-lib/node_modules/tslib/LICENSE.txt',
    'pdf-lib/node_modules/tslib/CopyrightNotice.txt',
  ].map((n) => 'node_modules/' + n),
  ...['react', 'react-dom', 'lucide-react', 'scheduler'].map(
    (n) => 'node_modules/' + n + '/LICENSE',
  ),
]
  .map((p) => p + '\n' + read(p))
  .concat(
    '@pdf-lib/fontkit · Andrew Dillon / Devon Govett\n' +
      read('node_modules/pdf-lib/LICENSE.md'),
  )
  .join('\n\n')
const page = String(html.source)
  .replace('<html lang="pt-BR">', '<html lang="pt-BR" data-preview="true">')
  .replace(/<link[^>]+stylesheet[^>]*>/, () => '<style>' + styles + '</style>')
  .replace(/<script[^>]+src=[^>]+><\/script>/, '')
  .replace(
    '</body>',
    () =>
      '<script type="module">' +
      code.replace(/<\/script/gi, '<\\/script') +
      '</script>\n<!--\n' +
      licenses.replaceAll('--', '—') +
      '\n-->\n</body>',
  )
if (
  !page.includes('data:font/woff2') ||
  (page.match(/data:font\/ttf;base64/g) || []).length < 2 ||
  page.length < 110000 ||
  /<script[^>]*\ssrc=|<link[^>]*href=/i.test(page)
)
  throw Error('Arquivo incompleto')
if (!page.includes('data-preview="true"'))
  throw Error('Falta identificar a prévia')
fs.writeFileSync('dist/Fono_Infantil_0.7.html', page)
