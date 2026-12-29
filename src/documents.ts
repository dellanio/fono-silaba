import type { FamilyLink } from './portal.ts'
import {
  documentName,
  receiptNumber,
  type OfficeDocument,
} from './filenames.ts'
import type { CarePlan } from './carePlans.ts'
import { PDFDocument, rgb, type PDFPage, type PDFFont, type RGB } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { strToU8, zipSync } from 'fflate'
import { noteLabels, reportTemplates, type Report } from './reports.ts'
import { currency, ledger, type Receipt } from './billing.ts'
import { medicalRecord } from './medicalRecord.ts'
import { type Clinic, prettyDate, today } from './clinic.ts'
import { total, percent, type Counts } from './domain.ts'

type Fonts = { regular: Uint8Array | string; bold: Uint8Array | string }
const W = 595.28,
  H = 841.89,
  L = 42,
  R = W - L,
  B = 777,
  CW = R - L
const color = (hex: number) =>
  rgb((hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255)
const ink = color(0x1d3027),
  pine = color(0x365b42),
  soft = color(0x526759),
  mist = color(0xe5ede2),
  line = color(0xd6ded6),
  rust = color(0x864123),
  pale = color(0xf9e0d5)
const flat = (value: string) => value.replace(/\s+/g, ' ').trim()
const rate = (counts: Counts) => (total(counts) ? percent(counts) + '%' : '—')

async function embedLogo(doc: PDFDocument, data: string) {
  try {
    const [type, body] = data.split(',')
    const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
    const header = new DataView(bytes.buffer)
    const png = type === 'data:image/png;base64'
    if (png) {
      // A tela de perfil reduz o logotipo a 160 px. Verifique as dimensões
      // antes da descompressão, inclusive nas vias recebidas pela API.
      if (
        header.getUint32(12) !== 0x49484452 ||
        header.getUint32(bytes.length - 8) !== 0x49454e44 ||
        header.getUint32(16) > 1024 ||
        header.getUint32(20) > 1024
      )
        throw Error()
    } else if (
      type !== 'data:image/jpeg;base64' ||
      header.getUint16(bytes.length - 2) !== 0xffd9
    ) {
      throw Error()
    }
    const image = png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes)
    if (
      !image.width ||
      !image.height ||
      image.width > 1024 ||
      image.height > 1024
    )
      throw Error()
    return image
  } catch {
    throw Error(
      'Não foi possível incluir o logotipo. Atualize a imagem no perfil ou desmarque a opção.',
    )
  }
}

// Medidas em pontos, coordenada vertical a partir do topo. Só os dados congelados
// na emissão entram no arquivo. As segundas vias não dependem da ficha atual.
async function layout(
  title: string,
  number: string,
  issued: string,
  fonts: Fonts,
  edition?:
    | { logo?: string; recipient: Report['recipient'] }
    | 'care-plan'
    | 'medical-record',
) {
  const doc = await PDFDocument.create({ updateMetadata: false })
  doc.registerFontkit(fontkit)
  const when = new Date(issued + 'T12:00:00Z')
  doc.setCreationDate(when)
  doc.setModificationDate(when)
  doc.setTitle(title + ' · Demonstração')
  const plan = edition === 'care-plan'
  const record = edition === 'medical-record'
  doc.setCreator(
    'Fono infantil ' +
      (record ? '1.0' : plan ? '0.9' : edition ? '0.6' : '0.4'),
  )
  const image =
    !record && !plan && edition?.logo
      ? await embedLogo(doc, edition.logo)
      : undefined
  const [regular, bold] = await Promise.all([
    doc.embedFont(fonts.regular, {
      customName: 'ManropeRegular',
      features: { liga: false },
    }),
    doc.embedFont(fonts.bold, {
      customName: 'ManropeBold',
      features: { liga: false },
    }),
  ])
  let page: PDFPage,
    y = 0
  const charset = new Set(regular.getCharacterSet())
  const clean = (s: string) =>
    [...s.normalize('NFC').replace(/[\t\u00A0]/g, ' ')]
      .map((c) => (charset.has(c.codePointAt(0)!) ? c : '?'))
      .join('')
  function text(
    str: string,
    x: number,
    top: number,
    size = 10,
    font = regular,
    c: RGB = ink,
    align: 'left' | 'right' | 'center' = 'left',
  ) {
    const v = clean(str)
    const w = font.widthOfTextAtSize(v, size)
    page.drawText(v, {
      x: x - (align === 'right' ? w : align === 'center' ? w / 2 : 0),
      y: H - top - size,
      size,
      font,
      color: c,
    })
  }
  function box(x: number, top: number, w: number, h: number, c: RGB = mist) {
    page.drawRectangle({ x, y: H - top - h, width: w, height: h, color: c })
  }
  function rule(top: number, x = L, end = R, c = line) {
    box(x, top, end - x, 0.7, c)
  }
  function wrap(
    raw: string,
    width: number,
    size: number,
    font: PDFFont = regular,
  ) {
    const out: string[] = []
    const fit = (s: string) => font.widthOfTextAtSize(s, size) <= width
    for (const paragraph of raw.split(/\r?\n/)) {
      let current = ''
      for (const word of clean(paragraph).trim().split(/\s+/)) {
        const candidate = current ? current + ' ' + word : word
        if (fit(candidate)) {
          current = candidate
          continue
        }
        if (current) out.push(current)
        current = ''
        for (const char of word) {
          if (!fit(current + char)) {
            out.push(current)
            current = ''
          }
          current += char
        }
      }
      out.push(current)
    }
    return out
  }
  function addPage() {
    page = doc.addPage([W, H])
    const first = doc.getPageCount() === 1
    if (image) {
      const { width, height } = image.scaleToFit(93, 31)
      page.drawImage(image, { x: L, y: H - 40 - height / 2, width, height })
    } else {
      ;[6, 12, 19, 10, 15, 6].forEach((h, i) =>
        box(L + 4 * i, 40 - h / 2, 2.15, h, pine),
      )
      text('Fono infantil', L + 31, 31, 12.5, bold)
    }
    box(R - 111, 28, 111, 23, pale)
    text('DEMONSTRAÇÃO', R - 55.5, 34, 8.4, bold, rust, 'center')
    if (edition) {
      text(
        record
          ? 'CONFIDENCIAL    /    USO INTERNO'
          : plan
            ? 'FONOAUDIOLOGIA    /    PEI'
            : 'RELATÓRIO    /    ' + edition.recipient.toUpperCase(),
        R - 125,
        34,
        8.6,
        bold,
        pine,
        'right',
      )
      text(title, L, 63, first ? 22 : 15, bold)
      text(number, R, first ? 72 : 68, 10, bold, pine, 'right')
      y = first ? 95 : 94
      return
    }
    text(title, L, first ? 68 : 63, first ? 25 : 15, bold)
    text(number, R, first ? 78 : 68, 10, bold, pine, 'right')
    y = first ? 110 : 95
  }
  function space(h: number) {
    if (y + h > B) {
      addPage()
      return true
    }
    return false
  }
  function section(label: string, minimum = 36) {
    space(32 + minimum)
    text(label, L, y, 14, bold)
    y += 26
  }
  function paragraph(
    raw: string,
    size = 11,
    x = L,
    width = CW,
    font = regular,
    c: RGB = ink,
    step = size * 1.45,
  ) {
    for (const row of wrap(raw, width, size, font)) {
      space(step)
      if (row) text(row, x, y, size, font, c)
      y += step
    }
  }
  function author(a: Report['author']) {
    const lines = wrap(
      (a.profession ? a.profession + '  ·  ' : '') +
        'CRFa ' +
        a.crfa +
        '  ·  ' +
        a.office,
      CW,
      9.8,
    )
    const name = wrap(a.name, CW, 11, bold)
    space(28 + 16 * name.length + 14 * lines.length)
    y += 9
    rule(y)
    y += 13
    for (const s of name) {
      text(s, L, y, 11, bold)
      y += 16
    }
    for (const s of lines) {
      text(s, L, y, 9.8, regular, soft)
      y += 14
    }
  }
  function finish() {
    const pages = doc.getPages()
    pages.forEach((p, i) => {
      page = p
      rule(791)
      text('Sem valor clínico ou fiscal', L, 801, 9, bold, soft)
      text(
        'Emissão em ' + prettyDate(issued),
        W / 2,
        801,
        9,
        regular,
        soft,
        'center',
      )
      text(
        'Página ' + (i + 1) + ' de ' + pages.length,
        R,
        801,
        9,
        regular,
        soft,
        'right',
      )
    })
    return doc.save()
  }
  addPage()
  return {
    get y() {
      return y
    },
    set y(n: number) {
      y = n
    },
    space,
    text,
    box,
    rule,
    wrap,
    section,
    paragraph,
    author,
    finish,
    regular,
    bold,
  }
}
export async function renderReport(r: Report, fonts: Fonts) {
  if (r.content) return personalizedReport(r, r.content, fonts)
  // As emissões até 0.5 preservam a composição e os metadados originais.
  const p = await layout(
    'Relatório de evolução',
    'Versão ' + r.version,
    r.issued,
    fonts,
  )
  const { text, box, rule, wrap, section, space, paragraph, regular, bold } = p
  text(
    prettyDate(r.start) + ' a ' + prettyDate(r.end) + '   /   ' + r.recipient,
    L,
    p.y,
    11,
    regular,
    soft,
  )
  p.y += 29
  const names = wrap(r.childName, CW - 38, 15, bold)
  const band = 42 + names.length * 20
  box(L, p.y, CW, band)
  names.forEach((n, i) => text(n, L + 16, p.y + 10 + 20 * i, 15, bold))
  text(
    'Nascimento em ' + prettyDate(r.birth),
    L + 16,
    p.y + 14 + 20 * names.length,
    10,
    regular,
    soft,
  )
  p.y += band + 18
  const attempts = r.sessions.reduce((n, s) => n + s.attempts, 0)
  ;[
    ['Sessões finalizadas', r.sessions.length],
    ['Tentativas', attempts],
    ['Metas', r.goals.length],
    ['Faltas', r.absences.length],
  ].forEach(([label, n], i) => {
    const x = L + (CW * i) / 4
    text(String(n), x, p.y, 18, bold, pine)
    text(String(label), x, p.y + 25, 9.5, regular, soft)
  })
  p.y += 55
  function tableHeading() {
    text('Acertos sem apoio por meta', L, p.y, 14, bold)
    p.y += 26
    box(L, p.y, CW, 23, pine)
    text('Meta', L + 10, p.y + 5, 9, bold, color(0xffffff))
    ;[
      ['Primeira sessão', 225],
      ['Última sessão', 318],
      ['Período', 423],
    ].forEach(([label, delta]) =>
      text(
        String(label),
        L + Number(delta),
        p.y + 5,
        9,
        bold,
        color(0xffffff),
        'center',
      ),
    )
    p.y += 23
  }
  space(106)
  tableHeading()
  for (const goal of r.goals) {
    const labels = wrap(goal.name, 162, 10.5, bold)
    const h = Math.max(45, labels.length * 14 + 15)
    if (p.y + h > B) {
      space(h + 50)
      tableHeading()
    }
    labels.forEach((s, i) => text(s, L + 10, p.y + 8 + i * 14, 10.5, bold))
    for (const [i, point] of [goal.first, goal.last].entries()) {
      const x = L + (i === 0 ? 225 : 318)
      text(
        point ? rate(point.counts) : '—',
        x,
        p.y + 6,
        11,
        bold,
        ink,
        'center',
      )
      if (point)
        text(prettyDate(point.date), x, p.y + 23, 8.6, regular, soft, 'center')
    }
    const n = total(goal.counts),
      x = L + 378
    text(rate(goal.counts), x, p.y + 6, 11, bold, pine)
    text(
      n ? goal.counts[0] + ' de ' + n : 'Sem tentativas',
      R - 8,
      p.y + 8,
      8.8,
      regular,
      soft,
      'right',
    )
    box(x, p.y + 27, 122, 4, line)
    if (n && goal.counts[0])
      box(x, p.y + 27, (122 * goal.counts[0]) / n, 4, pine)
    p.y += h
    rule(p.y)
  }
  p.y += 9
  paragraph(
    'O percentual do período divide os acertos sem apoio pelo total de tentativas de cada meta.',
    9.3,
    L,
    CW,
    regular,
    soft,
  )
  p.y += 16
  section('Sessões finalizadas', 26)
  for (let i = 0; i < r.sessions.length; i += 4) {
    if (space(37)) section('Sessões finalizadas', 36)
    r.sessions.slice(i, i + 4).forEach((s, j) => {
      const x = L + (CW * j) / 4
      text(prettyDate(s.date), x, p.y, 10.1, bold)
      text(
        s.attempts + (s.attempts === 1 ? ' tentativa' : ' tentativas'),
        x,
        p.y + 14,
        9.1,
        regular,
        soft,
      )
    })
    p.y += 36
  }
  p.y += 5
  if (r.absences.length) {
    section('Faltas', 20)
    paragraph(
      r.absences
        .map((a) => prettyDate(a.date) + ' · ' + a.status)
        .join('     /     '),
      10,
    )
    p.y += 12
  }
  section('Conclusão', 28)
  paragraph(r.conclusion, 10.9)
  p.author(r.author)
  return p.finish()
}

// As novas vias usam apenas a identificação e os trechos escolhidos na emissão.
async function personalizedReport(
  r: Report,
  content: NonNullable<Report['content']>,
  fonts: Fonts,
) {
  const template = reportTemplates[r.recipient]
  const p = await layout(
    template.title,
    'Versão ' + r.version,
    r.issued,
    fonts,
    {
      logo: content.logo,
      recipient: r.recipient,
    },
  )
  const { text, box, rule, wrap, space, regular, bold } = p
  const family = r.recipient === 'Família',
    school = r.recipient === 'Escola',
    medical = r.recipient === 'Médico'
  const accent = family ? color(0xab5838) : school ? pine : color(0x315c63)
  const fitNumber = (n: number, width: number, size: number) =>
    Math.min(size, width / bold.widthOfTextAtSize(String(n), 1))
  const rows = (
    lines: string[],
    x: number,
    top: number,
    size: number,
    step: number,
    font = regular,
    c = ink,
  ) => {
    lines.forEach((s, i) => {
      if (s) text(s, x, top + i * step, size, font, c)
    })
  }

  // A identificação da criança e a contagem ocupam a mesma faixa.
  text(
    prettyDate(r.start) + ' a ' + prettyDate(r.end),
    L,
    p.y,
    10.2,
    regular,
    soft,
  )
  const to = content.addressee
    ? wrap('Para ' + flat(content.addressee), CW - 157, 10.2, bold)
    : []
  to.forEach((s, i) => text(s, R, p.y + i * 14, 10.2, bold, accent, 'right'))
  p.y += 14 * Math.max(1, to.length) + 9
  const name = wrap(flat(r.childName), 256, 14, bold)
  const identity = []
  if (!school && r.birth) identity.push('Nascimento em ' + prettyDate(r.birth))
  if (school && content.school) identity.push(flat(content.school))
  if (family && content.guardian)
    identity.push(
      flat(content.guardian.name) +
        ' (' +
        flat(content.guardian.relation) +
        ')',
    )
  const details = identity.length
    ? wrap(identity.join('   ·   '), 256, 9.5)
    : []
  const height = Math.max(55, 22 + name.length * 18 + details.length * 13)
  box(L, p.y, CW, height, mist)
  const top = p.y + (height - name.length * 18 - details.length * 13) / 2
  rows(name, L + 13, top, 14, 18, bold)
  rows(details, L + 13, top + name.length * 18 + 2, 9.5, 13, regular, soft)
  box(L + 281, p.y + 11, 0.8, height - 22, color(0xc4d3c2))
  const attempts = r.sessions.reduce((n, s) => n + s.attempts, 0)
  const stats = [
    ['Sessões', r.sessions.length],
    ['Tentativas', attempts],
    ['Faltas', r.absences.length],
  ] as const
  stats.forEach(([label, n], i) => {
    const x = L + 281 + ((i + 0.5) * (CW - 281)) / 3
    text(
      String(n),
      x,
      p.y + height / 2 - 18,
      fitNumber(n, 69, 15.5),
      bold,
      pine,
      'center',
    )
    text(label, x, p.y + height / 2 + 4, 9.3, regular, soft, 'center')
  })
  p.y += height + 16

  function narrative(title: string, value?: string, featured = false) {
    if (!value) return
    const x = L + (featured ? 13 : 0)
    const lines = wrap(value, R - x, 10.6)
    const step = 14.6
    let start = 0
    while (start < lines.length) {
      const count = lines.length - start
      space(20 + step * Math.min(3, count))
      let take = Math.min(count, Math.floor((B - p.y - 20) / step))
      if (count - take === 1 && take > 2) take--
      if (featured) box(L, p.y + 1, 2.8, 17 + step * take, accent)
      text(
        title + (start ? '  ·  continuação' : ''),
        x,
        p.y,
        12.3,
        bold,
        featured ? accent : ink,
      )
      rows(lines.slice(start, start + take), x, p.y + 19, 10.6, step)
      p.y += 20 + take * step + 13
      start += take
    }
  }
  if (family) narrative(template.conclusion, r.conclusion, true)
  if (school) narrative(template.guidance, content.guidance, true)
  if (medical) narrative('Diagnóstico ou hipótese', content.diagnosis, true)

  // O período sempre mostra o total. Os pontos de comparação conservam a
  // primeira e a última data com tentativas, inclusive se a meta mudou.
  const heading = () => {
    text('Acertos sem apoio por meta', L, p.y, 12.3, bold)
    p.y += 21
    box(L, p.y, CW, 20, pine)
    const white = color(0xffffff)
    text('Meta', L + 9, p.y + 4, 9.3, bold, white)
    text('Primeira sessão', L + 213, p.y + 4, 9.3, bold, white, 'center')
    text('Última sessão', L + 303, p.y + 4, 9.3, bold, white, 'center')
    text('Período', L + 430, p.y + 4, 9.3, bold, white, 'center')
    p.y += 20
  }
  r.goals.forEach((g, i) => {
    const labels = wrap(flat(g.name), 151, 10, bold)
    const [hits, support, errors] = g.counts
    const n = total(g.counts),
      x = L + 359,
      width = R - x - 9
    const summary = hits + ' de ' + n
    const stacked = regular.widthOfTextAtSize(summary, 9.5) > width - 38
    const supportRows =
      medical && n
        ? wrap(
            support +
              ' com apoio  ·  ' +
              errors +
              (errors === 1 ? ' erro' : ' erros'),
            width,
            8.8,
          )
        : []
    const lines = Math.max(1, supportRows.length) + (stacked ? 1 : 0)
    const h = Math.max(37 + (lines - 1) * 12, labels.length * 13 + 12)
    const need = h + (i === r.goals.length - 1 ? 20 : 0)
    if (i === 0 || p.y + need > B) {
      space(41 + need)
      heading()
    }
    const mid = p.y + h / 2
    rows(labels, L + 9, mid - 6.5 * labels.length, 10, 13, bold)
    for (const [j, point] of [g.first, g.last].entries()) {
      const x = L + (j ? 303 : 213)
      text(
        point ? rate(point.counts) : '-',
        x,
        mid - (point ? 15 : 7),
        10.7,
        bold,
        ink,
        'center',
      )
      if (point)
        text(prettyDate(point.date), x, mid + 1, 8.8, regular, soft, 'center')
    }
    if (n) {
      const start = mid - 15 - (lines - 1) * 6
      text(rate(g.counts), x, start, 10.7, bold, pine)
      if (stacked) text(summary, x, start + 15, 8.8, regular, soft)
      else text(summary, R - 9, start + 1, 9.5, regular, soft, 'right')
      const detail = start + (stacked ? 28 : 16)
      if (medical) {
        rows(supportRows, x, detail, 8.8, 12, regular, soft)
      } else {
        box(x, detail + 5, width, 4, line)
        if (hits) box(x, detail + 5, (width * hits) / n, 4, pine)
      }
    } else text('Sem tentativas', x, mid - 6, 9.5, regular, soft)
    p.y += h
    rule(p.y)
  })
  p.y += 6
  space(15)
  text(
    'No período, o percentual corresponde aos acertos sem apoio divididos pelo total de tentativas da meta.',
    L,
    p.y,
    9.2,
    regular,
    soft,
  )
  p.y += 26

  const excerpts = content.excerpts.filter((e) =>
    template.fields.includes(e.field),
  )
  for (const [i, e] of excerpts.entries()) {
    const labels = wrap(noteLabels[e.field], 130, 9.3, bold)
    const lines = wrap(e.text, CW - 145, 10.25)
    const minHeight = Math.max(
      14 + 12 * labels.length,
      14 * Math.min(lines.length, 3),
    )
    if (i === 0 || p.y + minHeight > B) {
      space(minHeight + 21)
      text(template.excerpts, L, p.y, 12.3, bold)
      p.y += 21
    }
    const y = p.y
    rows(labels, L, y, 9.3, 12, bold, accent)
    text(prettyDate(e.date), L, y + 12 * labels.length + 1, 9.1, regular, soft)
    for (const s of lines) {
      if (space(14))
        text(prettyDate(e.date) + '  ·  continuação', L, p.y, 9.1, bold, accent)
      if (s) text(s, L + 145, p.y, 10.25, regular, ink)
      p.y += 14
    }
    if (lines.length * 14 < minHeight) p.y = y + minHeight
    p.y += 7
  }
  if (excerpts.length) p.y += 6
  if (!family) narrative(template.conclusion, r.conclusion)
  if (!school) narrative(template.guidance, content.guidance)

  // Reserve a identificação profissional junto à última linha de atendimentos.
  const authorName = wrap(flat(r.author.name), 304, 11.2, bold)
  const credentials = wrap(
    flat(r.author.profession) +
      '  ·  CRFa ' +
      flat(r.author.crfa) +
      '  ·  ' +
      flat(r.author.office),
    304,
    9.5,
  )
  const signHeight = Math.max(
    52,
    17 + authorName.length * 15 + credentials.length * 13,
  )
  function attendance(
    label: string,
    items: Report['sessions'] | Report['absences'],
    columns: number,
    tail: number,
  ) {
    if (!items.length) return
    const width = (CW + 8) / columns - 8
    for (let i = 0; i < items.length; i += columns) {
      const remaining = Math.ceil((items.length - i) / columns)
      const need = remaining <= 3 ? remaining * 21 + 12 + tail : 42
      if (i === 0 || p.y + need > B) {
        space(21 + need)
        text(label, L, p.y, 12.3, bold)
        p.y += 21
      }
      items.slice(i, i + columns).forEach((s, j) => {
        const x = L + j * (width + 8)
        const present = 'attempts' in s
        box(x, p.y, width, 18, present ? color(0xf1f5ef) : color(0xfaf1eb))
        text(prettyDate(s.date), x + 7, p.y + 3, 9.2, regular, soft)
        if (present)
          text(
            String(s.attempts),
            x + width - 7,
            p.y + 2.2,
            fitNumber(s.attempts, width - 72, 10),
            bold,
            pine,
            'right',
          )
        else text(s.status, x + width - 7, p.y + 3, 9.1, bold, rust, 'right')
      })
      p.y += 21
    }
    p.y += 12
  }
  const absentRows = Math.ceil(r.absences.length / 3)
  const tail =
    absentRows > 3 ? 42 : signHeight + (absentRows ? 33 + 21 * absentRows : 0)
  attendance('Tentativas por sessão', r.sessions, 4, tail)
  attendance('Faltas', r.absences, 3, signHeight)
  space(signHeight)
  rule(p.y)
  rows(authorName, L, p.y + 12, 11.2, 15, bold)
  rows(
    credentials,
    L,
    p.y + 12 + 15 * authorName.length,
    9.5,
    13,
    regular,
    soft,
  )
  rule(p.y + signHeight - 18, R - 171, R, soft)
  text(
    'Assinatura profissional',
    R - 85.5,
    p.y + signHeight - 14,
    9,
    regular,
    soft,
    'center',
  )
  return p.finish()
}

export async function renderReceipt(r: Receipt, fonts: Fonts) {
  const p = await layout(
    'Recibo de pagamento',
    'Nº ' + receiptNumber(r.number),
    r.issued,
    fonts,
  )
  const { text, box, rule, wrap, space, paragraph, regular, bold } = p
  text('Atendimento fonoaudiológico', L, p.y, 11, regular, soft)
  p.y += 37
  box(L, p.y, CW, 99)
  text('Valor recebido', L + 20, p.y + 17, 11, bold, pine)
  text(currency(r.cents), L + 20, p.y + 39, 29, bold)
  p.y += 119
  function detail(label: string, value: string) {
    const lines = wrap(value, CW - 168, 12, bold)
    const height = Math.max(44, lines.length * 17 + 24)
    space(height + 1)
    text(label, L, p.y + 13, 10.8, regular, soft)
    for (const [i, s] of lines.entries())
      text(s, L + 158, p.y + 12 + 17 * i, 12, bold)
    p.y += height
    rule(p.y)
  }
  detail('Pagador', r.payer)
  if (r.cpf)
    detail(
      'CPF do pagador',
      r.cpf.replace(/^(...)(...)(...)(..)$/, '$1.$2.$3-$4'),
    )
  detail('Criança', r.childName)
  detail('Referência', r.description)
  detail('Data do pagamento', prettyDate(r.date))
  detail('Forma de pagamento', r.method)
  p.y += 28
  paragraph(
    'Este recibo registra apenas o valor indicado acima. Ele faz parte de uma demonstração com dados fictícios.',
    11,
    L,
    CW,
    regular,
    soft,
  )
  p.y += 16
  p.author(r.author)
  return p.finish()
}

// O plano guarda a identificação e as metas no dia do registro. A segunda via
// usa apenas essa versão, mesmo que a ficha ou as metas já tenham mudado.
export async function renderCarePlan(plan: CarePlan, fonts: Fonts) {
  const p = await layout(
    'Plano individual',
    'Versão ' + plan.version,
    plan.recordedOn,
    fonts,
    'care-plan',
  )
  const { text, box, rule, wrap, space, bold, regular } = p
  const names = wrap(flat(plan.childName), CW - 167, 14, bold)
  const schools = plan.schoolName
    ? wrap(flat(plan.schoolName), CW - 167, 10)
    : []
  const height = Math.max(56, 23 + names.length * 18 + schools.length * 14)
  box(L, p.y, CW, height)
  let top = p.y + (height - names.length * 18 - schools.length * 14) / 2
  for (const line of names) {
    text(line, L + 14, top, 14, bold)
    top += 18
  }
  for (const line of schools) {
    text(line, L + 14, top + 2, 10, regular, soft)
    top += 14
  }
  box(R - 140, p.y + 10, 0.8, height - 20, color(0xc4d3c2))
  text(
    'Próxima revisão',
    R - 70,
    p.y + height / 2 - 17,
    9.5,
    regular,
    soft,
    'center',
  )
  text(
    prettyDate(plan.reviewOn),
    R - 70,
    p.y + height / 2 - 4,
    13,
    bold,
    pine,
    'center',
  )
  p.y += height + 14

  // Mantém o rótulo junto das primeiras linhas e repete o contexto quando
  // uma orientação ou um critério ocupa mais de uma página.
  function block(label: string, value: string, goal?: number) {
    if (!value.trim()) return
    const x = goal ? L + 34 : L
    const rows = wrap(value.trim().replace(/\r?\n\s*\n/g, '\n\n'), R - x, 10.5)
    const step = 14.5
    let i = 0
    while (i < rows.length) {
      const left = rows.length - i
      space(19 + Math.min(left, 3) * step)
      const heading = i
        ? (goal ? 'Meta ' + goal + '  ·  ' : '') + label + '  ·  continuação'
        : label
      text(heading, x, p.y, goal ? 10 : 12.2, bold, pine)
      p.y += goal ? 15 : 19
      let take = Math.min(left, Math.floor((B - p.y) / step))
      if (left - take === 1 && take > 2) take--
      for (const row of rows.slice(i, i + take)) {
        if (row) text(row, x, p.y, 10.5)
        p.y += step
      }
      i += take
    }
    p.y += goal ? 6 : 12
  }

  block('Balanço da revisão', plan.reflection)
  block('Prioridade do plano', plan.priority)
  plan.goals.forEach((goal, i) => {
    const title = wrap(flat(goal.name), CW - 34, 11.5, bold)
    const area = wrap(flat(goal.area), CW - 34, 9.5)
    space(84 + title.length * 16 + area.length * 13)
    rule(p.y)
    p.y += 9
    const number = String(i + 1).padStart(2, '0')
    box(L, p.y, 25, 23)
    text(
      number,
      L + 12.5,
      p.y + 4,
      Math.min(10, 21 / bold.widthOfTextAtSize(number, 1)),
      bold,
      pine,
      'center',
    )
    for (const row of title) {
      text(row, L + 34, p.y, 11.5, bold)
      p.y += 16
    }
    for (const row of area) {
      text(row, L + 34, p.y, 9.5, regular, soft)
      p.y += 13
    }
    p.y += 5
    block('Estratégia', goal.strategy, i + 1)
    block('Critério', goal.criterion, i + 1)
    p.y += 5
  })

  block('Para a família', plan.family)
  block('Para a escola', plan.school)
  p.author({
    name: flat(plan.professional),
    profession: '',
    crfa: flat(plan.crfa),
    office: flat(plan.office),
  })
  return p.finish()
}

// O prontuário é uma cópia de consulta da ficha na data indicada. Nenhum
// identificador ou texto de outro cadastro integra o nome ou os metadados.
export async function renderMedicalRecord(
  data: Clinic,
  childId: string,
  fonts: Fonts,
  links: FamilyLink[] = [],
  day = today(),
): Promise<Uint8Array> {
  const { child, sections, visits, closed } = medicalRecord(
    data,
    childId,
    links,
  )
  const name = flat(child.name)
  const shortName = name.length <= 22 ? name : name.slice(0, 21) + '…'
  const p = await layout(
    'Prontuário clínico',
    shortName + '  ·  ' + prettyDate(child.birth),
    day,
    fonts,
    'medical-record',
  )
  const { regular, bold, box, text, rule, wrap, space } = p
  const names = wrap(name, CW - 164, 15, bold)
  const height = names.length * 19 + 43
  box(L, p.y, CW, height)
  box(L, p.y, 3, height, pine)
  names.forEach((s, i) => text(s, L + 15, p.y + 11 + i * 19, 15, bold))
  text(
    'Nascimento em ' + prettyDate(child.birth),
    L + 15,
    p.y + height - 23,
    10,
    regular,
    soft,
  )
  box(R - 133, p.y + 10, 0.7, height - 20, line)
  text(
    'Sessões finalizadas',
    R - 67,
    p.y + height / 2 - 16,
    9.4,
    regular,
    soft,
    'center',
  )
  text(
    closed + ' de ' + visits,
    R - 67,
    p.y + height / 2 - 3,
    13,
    bold,
    pine,
    'center',
  )
  p.y += height + 5
  for (const [index, section] of sections.entries()) {
    const n = String(index + 1).padStart(2, '0')
    function chapter(continued = false) {
      p.y += 10
      box(L, p.y, 25, 21, pine)
      text(n, L + 12.5, p.y + 4, 9.6, bold, rgb(1, 1, 1), 'center')
      text(section.title, L + 33, p.y, 14, bold)
      if (continued) text('Continuação', R, p.y + 4, 9, regular, soft, 'right')
      p.y += 28
    }
    let first = true
    for (const entry of section.entries) {
      // Os rótulos são da aplicação. Quebrar também valores sem espaços e
      // repetir o título da seção e o contexto da entrada em cada página.
      const fields = entry.fields.flatMap(([label, value]) => {
        if (!value?.trim()) return []
        return [
          {
            label: wrap(label, 127, 9.2, bold),
            lines: wrap(
              value.trim().replace(/\n(\s*\n)+/g, '\n\n'),
              CW - 140,
              10.3,
            ),
          },
        ]
      })
      const measures = (entry.measures ?? []).map((m) => ({
        ...m,
        lines: wrap(flat(m.name), CW - 295, 9.6),
      }))
      const heading = () => {
        if (entry.heading) {
          box(L, p.y, CW, 20)
          text(entry.heading, L + 7, p.y + 4, 10, bold, pine)
          p.y += 25
        }
      }
      const nextPage = () => {
        space(B)
        chapter(true)
        heading()
      }
      const fieldHeight = fields.reduce(
        (h, f) => h + 4 + 14 * Math.max(f.lines.length, f.label.length),
        0,
      )
      const tableHeight = measures.length
        ? 22 + measures.reduce((h, m) => h + 6 + 14 * m.lines.length, 0)
        : 0
      const required =
        (first ? 38 : 0) + (entry.heading ? 25 : 0) + fieldHeight + tableHeight
      // Manter registros curtos juntos. Reservar ao menos as primeiras
      // linhas dos mais longos junto com o título.
      const moved = space(required <= 340 ? required : 112)
      if (first || moved) chapter(!first)
      first = false
      heading()
      for (const field of fields) {
        let row = 0
        while (row < field.lines.length) {
          const min = Math.max(
            field.label.length,
            Math.min(field.lines.length - row, 2),
          )
          if (p.y + min * 14 > B) nextPage()
          field.label.forEach((label, i) =>
            text(label, L + 1, p.y + i * 14, 9.2, bold, soft),
          )
          const count = Math.min(
            Math.floor((B - p.y) / 14),
            field.lines.length - row,
          )
          for (let i = 0; i < count; i++) {
            const s = field.lines[row + i]
            if (s) text(s, L + 140, p.y + 14 * i, 10.3, regular)
          }
          p.y += 14 * Math.max(count, field.label.length)
          row += count
        }
        p.y += 4
      }
      function columns() {
        box(L, p.y, CW, 17, mist)
        text('Meta', L + 7, p.y + 3, 9, bold, pine)
        ;['Sem apoio', 'Com apoio', 'Erros', 'Total'].forEach((s, j) =>
          text(s, R - 202 + j * 64, p.y + 3, 9, bold, pine, 'right'),
        )
        p.y += 17
      }
      for (const [i, m] of measures.entries()) {
        const h = 6 + m.lines.length * 14
        if (p.y + h + (i ? 0 : 17) > B) {
          nextPage()
          columns()
        } else if (!i) columns()
        m.lines.forEach((s, j) => text(s, L + 7, p.y + 3 + j * 14, 9.6))
        ;[...m.counts, total(m.counts)].forEach((value, j) =>
          text(
            String(value),
            R - 202 + j * 64,
            p.y + 3,
            9.6,
            j === 3 ? bold : regular,
            ink,
            'right',
          ),
        )
        p.y += h
        rule(p.y)
      }
      if (entry.heading || fields.length > 1) p.y += 6
    }
  }
  return p.finish()
}

export function renderDocument(item: OfficeDocument, fonts: Fonts) {
  if ('number' in item) return renderReceipt(item, fonts)
  if ('recordedOn' in item) return renderCarePlan(item, fonts)
  return renderReport(item, fonts)
}

export async function exportClinic(
  d: Clinic,
  fonts: Fonts,
  links: FamilyLink[] = [],
  signed: Array<{ code: string; bytes: Uint8Array }> = [],
) {
  const parts: Record<string, Uint8Array> = {
    'consultorio.json': strToU8(JSON.stringify(d, null, 2)),
  }
  if (links.length)
    parts['familia.json'] = strToU8(JSON.stringify({ links }, null, 2))
  for (const [i, r] of (d.reports ?? []).entries())
    parts['relatorios/' + (i + 1) + '_' + documentName(r)] = await renderReport(
      r,
      fonts,
    )
  for (const [i, plan] of (d.carePlans ?? []).entries())
    parts['planos/' + (i + 1) + '_' + documentName(plan)] =
      await renderCarePlan(plan, fonts)
  for (const r of ledger(d).receipts)
    parts['recibos/' + documentName(r)] = await renderReceipt(r, fonts)
  if (signed.length) {
    const index = signed.map(({ bytes, ...entry }) => {
      const file = entry.code + '.pdf'
      parts['assinados/' + file] = bytes
      return { ...entry, file }
    })
    parts['assinados/indice.json'] = strToU8(JSON.stringify(index, null, 2))
  }
  return zipSync(parts, { level: 1 })
}
