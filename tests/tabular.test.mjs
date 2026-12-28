import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DOMParser } from '@xmldom/xmldom'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { readTable, workbook } from '../src/tabular.ts'

// A aplicação usa o DOMParser do navegador. No Node, o parser de testes
// transforma os avisos de XML malformado em erros em vez de exibi-los.
globalThis.DOMParser = class extends DOMParser {
  constructor() {
    super({
      onError(_level, message) {
        throw Error(message)
      },
    })
  }
}
const csv = (content) => readTable(new File([content], 'Fichas.CSV'))
const xlsx = (content) => readTable(new File([content], 'modelo.xlsx'))
const sample = [
  ['Criança', 'Descrição', 'Vazio'],
  ['João Silva', 'Bola, mão; "olá"!', ''],
  ['', 'Contou\numa cena', 'Escola'],
]

test('CSV em UTF-8 com BOM, aspas e campos vazios conserva a linha física e as quebras', async () => {
  for (const sep of [';', ',', '\t']) {
    const data = sample
      .map((row) =>
        row.map((value) => '"' + value.replaceAll('"', '""') + '"').join(sep),
      )
      .join('\r\n')
    assert.deepEqual(
      await csv('\uFEFF\r\n' + data + '\r\n\r\nLia' + sep + sep + '\r\n'),
      [
        { line: 2, cells: sample[0] },
        { line: 3, cells: sample[1] },
        { line: 4, cells: sample[2] },
        { line: 7, cells: ['Lia', '', ''] },
      ],
    )
  }
  assert.deepEqual((await csv('Nome;WhatsApp\nJoão;+5511987654321'))[1].cells, [
    'João',
    '+5511987654321',
  ])
})

test('CSV recusa planilha sem dados, codificação incorreta, aspas incompatíveis e fórmulas', async () => {
  for (const value of [
    '',
    ' ;  ;\r\n',
    'Nome;Contato\r\n',
    'A;B\n"abc;d',
    'A;B\nx"y;z',
    'A;B\n"oi"x;c',
    'A;B\nx;=1+1',
    'A;B\nx;\0',
  ])
    await assert.rejects(csv(value))
  await assert.rejects(csv(new Uint8Array([0x80, 0x99])), /UTF-8/)
  await assert.rejects(readTable(new File(['abc'], 'arquivo.xls')), /CSV.*XLSX/)
  await assert.rejects(csv('x'.repeat(1024 * 1024 + 1)), /1 MiB/)
  await assert.rejects(csv('a;b\n' + 'a;b\n'.repeat(1001)), /1.000/)
  await assert.rejects(csv('a;b\n' + ';'.repeat(64) + 'd'), /64/)
})

test('o modelo XLSX conserva acentos, campos vazios, aspas e a posição das colunas', async () => {
  const rows = [
    ...sample,
    ['João & Vera', '<objeto> > exemplo', 'com acento'],
    Array(25).fill('a'),
  ]
  const bytes = workbook(rows)
  assert.deepEqual(
    await xlsx(bytes),
    rows.map((cells, i) => ({ cells, line: i + 1 })),
  )
  assert.ok(
    strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']).includes(
      '&lt;objeto&gt;',
    ),
  )
})

function altered(entries) {
  const parts = unzipSync(workbook(sample))
  for (const [name, value] of Object.entries(entries)) {
    parts[name] = strToU8(
      typeof value === 'function' ? value(strFromU8(parts[name])) : value,
    )
  }
  return zipSync(parts)
}
const sheet = 'xl/worksheets/sheet1.xml'
const rows = (body) =>
  '<worksheet><sheetData><row r="2"><c r="A2" t="inlineStr"><is><t>Nome</t></is></c></row>' +
  body +
  '</sheetData></worksheet>'

test('XLSX aceita strings compartilhadas e ricas, linhas esparsas, datas internas e formatos personalizados', async () => {
  const data = altered({
    'xl/sharedStrings.xml':
      '<sst><si><r><t>José </t></r><r><t>Araújo</t></r></si></sst>',
    'xl/styles.xml':
      '<styleSheet><numFmts><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="165"/></cellXfs></styleSheet>',
    [sheet]: rows(
      '<row r="7"><c r="A7" t="s"><v>0</v></c><c r="C7" s="1" t="n"><v>43831</v></c><c r="D7" s="2"><v>43832</v></c><c r="E7" t="d"><v>2022-12-22T00:00:00</v></c></row>',
    ),
  })
  assert.deepEqual((await xlsx(data))[1], {
    line: 7,
    cells: ['José Araújo', '', '2020-01-01', '2020-01-02', '2022-12-22'],
  })
})

test('XLSX entende a época 1904 e relações de caminho absoluto', async () => {
  const data = altered({
    'xl/workbook.xml': (value) =>
      value.replace('<sheets>', '<workbookPr date1904="1"/><sheets>'),
    'xl/_rels/workbook.xml.rels': (value) =>
      value.replace('Target="worksheets', 'Target="/xl/worksheets'),
    'xl/styles.xml':
      '<styleSheet><cellXfs><xf numFmtId="14"/></cellXfs></styleSheet>',
    [sheet]: rows('<row r="3"><c r="A3" s="0" t="n"><v>42369</v></c></row>'),
  })
  assert.equal((await xlsx(data))[1].cells[0], '2020-01-01')
})

test('XLSX inválido, oculto, com várias abas, fórmulas, macros ou referências externas não é importado', async () => {
  await assert.rejects(xlsx('não é um XLSX'))
  for (const [path, data] of [
    [
      'xl/workbook.xml',
      (v) => v.replace('<sheets>', '<sheets><sheet name="Outra"/>'),
    ],
    ['xl/workbook.xml', (v) => v.replace('<sheet ', '<sheet state="hidden" ')],
    ['xl/vbaProject.bin', 'x'],
    ['xl/externalLinks/externalLink1.xml', '<externalLink/>'],
    [sheet, ''],
    [sheet, '<!DOCTYPE data><worksheet/>'],
    [sheet, '<worksheet>'],
    [sheet, rows('<row r="3"><c r="A3"><f>1+1</f><v>2</v></c></row>')],
    [sheet, rows('<row r="3"><c r="A3" t="e"><v>#REF!</v></c></row>')],
    [sheet, rows('<row r="3"><c r="A3" t="s"><v>8</v></c></row>')],
    [sheet, rows('<row r="3"><c r="XFD3"><v>2</v></c></row>')],
    [
      sheet,
      rows('<row r="3"><c r="A3"><v>2</v></c><c r="A3"><v>3</v></c></row>'),
    ],
  ])
    await assert.rejects(xlsx(altered({ [path]: data })), Error, path)
  const huge = altered({ 'xl/sharedStrings.xml': ' '.repeat(8 * 1024 * 1024) })
  await assert.rejects(xlsx(huge), /8 MiB/)
})
