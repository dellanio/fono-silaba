import { unzipSync, type Unzipped } from 'fflate'
export { workbook } from './workbook.ts'

export type TableRow = { line: number; cells: string[] }
const MiB = 1024 * 1024
const maxColumns = 64
const badBook =
  'Não foi possível ler a planilha. Use um arquivo XLSX válido, sem senha.'
const tooWide = 'A planilha pode ter até 64 colunas.'
const formulas =
  'Remova as fórmulas da planilha. Cole somente os valores antes de importar.'
class TableError extends Error {}
function fail(message: string): never {
  throw new TableError(message)
}

function decode(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return fail('Codificação inválida. Salve o arquivo em UTF-8.')
  }
}

function append(rows: TableRow[], line: number, cells: string[]) {
  if (cells.length > maxColumns) fail('Linha ' + line + '. ' + tooWide)
  if (!cells.some((c) => c.trim())) return
  if (rows.length >= 1001)
    fail('Importe até 1.000 linhas de dados por arquivo, além do cabeçalho.')
  for (const value of cells) {
    if (/^\s*=/.test(value)) fail('Linha ' + line + '. ' + formulas)
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))
      fail('A linha ' + line + ' contém caracteres de controle inválidos.')
  }
  rows.push({ line, cells })
}

// O separador é o primeiro delimitador fora das aspas no cabeçalho.
// O número informado na prévia é a linha física onde cada registro começou.
function readCsv(bytes: Uint8Array) {
  const source = decode(bytes).replace(/\r\n?/g, '\n')
  const rows: TableRow[] = []
  let line = 1,
    start = 1,
    field = '',
    separator = '',
    cells: string[] = []
  let quoted = false,
    closed = false
  const invalid = () => fail('Confira as aspas do CSV na linha ' + start + '.')
  for (let i = 0; i <= source.length; i++) {
    const char = source[i] ?? '\n'
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        if (char === '\n') line++
        field += char
      }
      continue
    }
    if (!separator && [',', ';', '\t'].includes(char)) separator = char
    if (char === separator || char === '\n') {
      cells.push(field)
      if (cells.length > maxColumns) fail('Linha ' + start + '. ' + tooWide)
      field = ''
      closed = false
      if (char === '\n') {
        append(rows, start, cells)
        start = ++line
        cells = []
      }
    } else if (closed) {
      if (char !== ' ') invalid()
    } else if (char === '"') {
      if (field) invalid()
      quoted = true
    } else field += char
  }
  if (quoted) invalid()
  return rows
}

function unzipBook(bytes: Uint8Array) {
  const seen = new Set<string>()
  let total = 0
  return unzipSync(bytes, {
    filter: ({ name, size, originalSize, compression }) => {
      if (
        seen.has(name) ||
        seen.size >= 128 ||
        !Number.isSafeInteger(originalSize) ||
        originalSize < 0 ||
        size > bytes.length ||
        (!compression && size !== originalSize)
      )
        fail(badBook)
      seen.add(name)
      total += originalSize
      if (total > 8 * MiB)
        fail(
          'A planilha ultrapassa 8 MiB descompactados. Copie somente os dados para o modelo.',
        )
      if (
        /vbaProject|^xl\/(?:externalLinks|macrosheets|activeX|embeddings)\//i.test(
          name,
        )
      )
        fail(
          'Use uma planilha sem macros, objetos incorporados ou conexões externas.',
        )
      // Nada é extraído para o disco e somente estas partes da pasta são lidas.
      return /^(?:\[Content_Types\]\.xml|xl\/(?:_rels\/workbook\.xml\.rels|(?:workbook|styles|sharedStrings|worksheets\/[\w.-]+)\.xml))$/.test(
        name,
      )
    },
  })
}
function xml(files: Unzipped, name: string, root: string) {
  const part = files[name]
  if (!part) fail(badBook)
  const source = decode(part)
  if (/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(source)) fail(badBook)
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (
    doc.documentElement?.localName !== root ||
    doc.getElementsByTagNameNS('*', 'parsererror').length
  )
    fail(badBook)
  return doc.documentElement
}
function nodes(parent: Element, tag: string) {
  return Array.from(parent.getElementsByTagNameNS('*', tag))
}
function textParts(node: Element) {
  return nodes(node, 't')
    .filter((t) => t.parentElement?.localName !== 'rPh')
    .map((t) => t.textContent ?? '')
    .join('')
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
}
function dateFormats(files: Unzipped) {
  const filename = 'xl/styles.xml'
  if (!files[filename]) return []
  const styles = xml(files, filename, 'styleSheet')
  const custom = new Set<string>()
  for (const fmt of nodes(styles, 'numFmt')) {
    const code = (fmt.getAttribute('formatCode') ?? '').replace(
      /"[^"]*"|\\.|\[[^\]]*\]/g,
      '',
    )
    if (/[yd]/i.test(code)) custom.add(fmt.getAttribute('numFmtId') ?? '')
  }
  const xfs = nodes(styles, 'cellXfs')[0]
  if (!xfs) return []
  return nodes(xfs, 'xf').map((style) => {
    const id = style.getAttribute('numFmtId') ?? '0'
    const n = Number(id)
    return (
      (n >= 14 && n <= 17) ||
      n === 22 ||
      (n >= 27 && n <= 36) ||
      (n >= 50 && n <= 58) ||
      custom.has(id)
    )
  })
}
function excelDay(number: number, epoch1904: boolean, line: number) {
  const days = Math.floor(number)
  if (days < 0 || days > 2958465 || (!epoch1904 && days === 60))
    fail('Data de planilha inválida na linha ' + line + '.')
  // No calendário de 1900, o Excel conta um 29 de fevereiro inexistente.
  const epoch = epoch1904
    ? Date.UTC(1904, 0, 1)
    : Date.UTC(1899, 11, days < 60 ? 31 : 30)
  const day = new Date(epoch + days * 86400000).toISOString()
  if (day.startsWith('+'))
    fail('Data de planilha inválida na linha ' + line + '.')
  return day.slice(0, 10)
}

function readBook(bytes: Uint8Array) {
  const files = unzipBook(bytes)
  if (
    !files['[Content_Types].xml'] ||
    /macroEnabled|vbaProject/i.test(decode(files['[Content_Types].xml']))
  )
    fail(badBook)
  const book = xml(files, 'xl/workbook.xml', 'workbook')
  const sheets = nodes(book, 'sheet')
  if (
    sheets.length !== 1 ||
    !['', 'visible'].includes(sheets[0].getAttribute('state') ?? '')
  )
    fail('Use um arquivo XLSX com uma única aba visível.')
  const id = Array.from(sheets[0].attributes).find(
    (attr) => attr.localName === 'id',
  )?.value
  const rels = xml(files, 'xl/_rels/workbook.xml.rels', 'Relationships')
  const rel = nodes(rels, 'Relationship').find(
    (node) => node.getAttribute('Id') === id,
  )
  if (!id || !rel || rel.getAttribute('TargetMode') === 'External')
    fail(badBook)
  const target = (rel.getAttribute('Target') ?? '').replace(/^\/xl\//, '')
  if (!/^worksheets\/[\w.-]+\.xml$/.test(target)) fail(badBook)
  const sheet = xml(files, 'xl/' + target, 'worksheet')
  if (nodes(sheet, 'f').length) fail(formulas)
  const epoch1904 = ['true', '1'].includes(
    nodes(book, 'workbookPr')[0]?.getAttribute('date1904') ?? '',
  )
  const dates = dateFormats(files)
  const strings = files['xl/sharedStrings.xml']
    ? nodes(xml(files, 'xl/sharedStrings.xml', 'sst'), 'si').map(textParts)
    : []
  const rows: TableRow[] = []
  let last = 0,
    totalChars = 0
  function cellValue(cell: Element, line: number) {
    const type = cell.getAttribute('t') || 'n'
    if (type === 'inlineStr') return textParts(cell)
    const value = nodes(cell, 'v')[0]?.textContent ?? ''
    if (type === 's') {
      if (!/^\d+$/.test(value) || strings[Number(value)] === undefined)
        fail(badBook)
      return strings[Number(value)]
    }
    if (type === 'str' || !value) return value
    if (type === 'd') return value.replace(/T\d{2}:\d{2}:\d{2}.*$/, '')
    if (type !== 'n' || !Number.isFinite(Number(value)))
      fail(
        'Confira o tipo das células na linha ' +
          line +
          '. Cole apenas texto, números ou datas.',
      )
    if (dates[Number(cell.getAttribute('s') || 0)])
      return excelDay(Number(value), epoch1904, line)
    return /e/i.test(value) ? String(Number(value)) : value
  }
  for (const row of nodes(sheet, 'row')) {
    const line = Number(row.getAttribute('r') ?? last + 1)
    if (!Number.isSafeInteger(line) || line <= last || line > 1048576)
      fail(badBook)
    last = line
    const cells: string[] = []
    for (const cell of nodes(row, 'c')) {
      const reference = cell.getAttribute('r')
      if (reference) {
        const parsed = /^([A-Z]{1,3})(\d+)$/.exec(reference)
        if (!parsed || Number(parsed[2]) !== line) fail(badBook)
        let column = 0
        for (const char of parsed[1])
          column = column * 26 + char.charCodeAt(0) - 64
        if (column > maxColumns) fail('Linha ' + line + '. ' + tooWide)
        if (column <= cells.length) fail(badBook)
        while (cells.length < column - 1) cells.push('')
      }
      if (cells.length >= maxColumns) fail(tooWide)
      const value = cellValue(cell, line)
      totalChars += value.length
      if (totalChars > 8 * MiB)
        fail('A tabela ultrapassa o limite de 8 MiB de texto.')
      cells.push(value)
    }
    append(rows, line, cells)
  }
  return rows
}

export async function readTable(file: File): Promise<TableRow[]> {
  if (!/\.(csv|xlsx)$/i.test(file.name))
    fail('Selecione uma planilha CSV ou XLSX.')
  if (file.size > MiB) fail('Use um arquivo com no máximo 1 MiB.')
  if (!file.size) fail('O arquivo está vazio.')
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    return fail('Não foi possível abrir o arquivo. Selecione-o novamente.')
  }
  try {
    const rows = /\.csv$/i.test(file.name) ? readCsv(bytes) : readBook(bytes)
    if (rows.length < 2)
      fail('Inclua o cabeçalho e pelo menos uma linha de dados.')
    return rows
  } catch (error) {
    if (error instanceof TableError) throw error
    return fail(badBook)
  }
}
