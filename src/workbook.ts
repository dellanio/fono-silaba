import { strToU8, zipSync } from 'fflate'

const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pkg = 'http://schemas.openxmlformats.org/package/2006'
function xml(s: string) {
  return strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + s)
}
function escapeCell(text: string) {
  return text
    .replace(/_x([a-f0-9]{4})_/gi, '_x005F_x$1_')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

// Modelo com células de texto. Isso preserva zeros iniciais, números de
// telefone e datas brasileiras, sem transformar o conteúdo em fórmulas.
export function workbook(rows: string[][]): Uint8Array {
  const count = Math.max(...rows.map((row) => row.length))
  if (!count || count > 64) throw Error('Confira as colunas do modelo.')
  const columns = Array.from({ length: count }, (_, i) => {
    const width = Math.min(
      48,
      Math.max(18, ...rows.map((r) => (r[i]?.length ?? 0) + 5)),
    )
    return (
      '<col min="' +
      (i + 1) +
      '" max="' +
      (i + 1) +
      '" width="' +
      width +
      '" customWidth="1" style="1"/>'
    )
  }).join('')
  const content = rows
    .map((row, i) => {
      const cells = row
        .map((value, j) => {
          const col =
            (j < 26 ? '' : String.fromCharCode(64 + Math.floor(j / 26))) +
            String.fromCharCode(65 + (j % 26))
          return (
            '<c r="' +
            col +
            (i + 1) +
            '" t="inlineStr" s="' +
            (i === 0 ? 2 : 1) +
            '"><is><t xml:space="preserve">' +
            escapeCell(value) +
            '</t></is></c>'
          )
        })
        .join('')
      return '<row r="' + (i + 1) + '">' + cells + '</row>'
    })
    .join('')
  return zipSync(
    {
      '[Content_Types].xml': xml(`<Types xmlns="${pkg}/content-types">
     <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
     <Default Extension="xml" ContentType="application/xml"/>
     <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
     <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
     <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
   </Types>`),
      '_rels/.rels': xml(
        `<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
      'xl/workbook.xml': xml(
        `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Importação" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      'xl/_rels/workbook.xml.rels':
        xml(`<Relationships xmlns="${pkg}/relationships">
     <Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>
     <Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/>
   </Relationships>`),
      'xl/styles.xml': xml(`<styleSheet xmlns="${ns}">
      <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF193D36"/><name val="Calibri"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC0E9D9"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="3">
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
        <xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyFont="1"/>
      </cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
   </styleSheet>`),
      'xl/worksheets/sheet1.xml': xml(`<worksheet xmlns="${ns}">
     <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
     <sheetFormatPr defaultRowHeight="20"/>
     <cols>${columns}</cols><sheetData>${content}</sheetData>
   </worksheet>`),
    },
    { level: 6 },
  )
}
