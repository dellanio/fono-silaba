import { documentName } from '../src/filenames.ts'
import { fonts } from './fonts.mjs'
import {
  renderDocument,
  renderMedicalRecord,
  exportClinic,
} from '../src/documents.ts'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { ApiError, createApi } from './api.mjs'
import { openDatabase } from './database.mjs'

const defaultDirectory = fileURLToPath(new URL('../data/', import.meta.url))
const routes = new Map([
  ['/api/register', 'POST'],
  ['/api/login', 'POST'],
  ['/api/logout', 'POST'],
  ['/api/me', 'GET'],
  ['/api/data', 'PUT'],
  ['/api/counts/access', 'POST'],
  ['/api/counts/recover', 'POST'],
  ['/api/audit/list', 'POST'],
  ['/api/audit/export', 'POST'],
  ...['status', 'connect', 'finish', 'review', 'apply', 'disconnect'].map(
    (action) => ['/api/calendar/' + action, 'POST'],
  ),
  ...['review', 'confirm', 'download'].map((action) => [
    '/api/signatures/' + action,
    'POST',
  ]),
  ...[
    'list',
    'invite',
    'accept',
    'revoke',
    'leave',
    'board',
    'check',
    'apply',
  ].map((action) => ['/api/team/' + action, 'POST']),
  ['/api/family/list', 'POST'],
  ['/api/family/create', 'POST'],
  ['/api/family/revoke', 'POST'],
  ['/api/portal/view', 'POST'],
  ['/api/portal/reply', 'POST'],
])
const maxBytes = 4 * 1024 * 1024

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

async function bodyOf(req, limit = maxBytes) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''))
    throw new ApiError(415, 'Envie os dados em JSON.')
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > limit)
      throw new ApiError(
        413,
        limit === maxBytes
          ? 'Limite de 4 MB por consultório excedido.'
          : 'O pedido excede o tamanho permitido.',
      )
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {}
  throw new ApiError(400, 'Confira o formato do pedido.')
}

async function serve(pathname, res) {
  const portal = pathname === '/familia'
  const file = pathname === '/' || portal ? '/index.html' : pathname
  const assets = /^\/assets\/[A-Za-z0-9_-]+\.(js|css|woff2)$/
  if (file !== '/index.html' && !assets.test(file))
    throw new ApiError(404, 'Página não encontrada.')
  const mime = {
    html: 'text/html; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    woff2: 'font/woff2',
  }
  let content
  try {
    content = await readFile(new URL('../dist' + file, import.meta.url))
  } catch {
    throw new ApiError(
      404,
      'Compile a aplicação com npm run build antes de abrir a página.',
    )
  }
  if (portal) {
    content = content
      .toString('utf8')
      .replace(/<title>.*?<\/title>/i, '<title>Atividade para casa</title>')
  }
  res.writeHead(200, { 'Content-Type': mime[file.split('.').at(-1)] })
  res.end(content)
}

function checkRequest(req, port) {
  const { host, origin } = req.headers
  const local = host === '127.0.0.1:' + port || host === 'localhost:' + port
  const changes = req.method !== 'GET'
  // A navegação de retorno só carrega uma página estática. A troca do código
  // exige POST local com sessão SameSite=Strict e estado de uso único.
  if (
    local &&
    req.method === 'GET' &&
    req.url.split('?')[0] === '/api/calendar/callback'
  )
    return
  if (
    !local ||
    ((changes || origin) && origin !== 'http://' + host) ||
    (changes && req.headers['x-fono'] !== '1') ||
    req.headers['sec-fetch-site'] === 'cross-site'
  )
    throw new ApiError(403, 'Acesse pelo endereço local do consultório.')
}

export async function startLocal({
  port = 3210,
  directory = defaultDirectory,
  clock = Date.now,
  google,
  signing,
} = {}) {
  let api
  const server = createServer(
    { requestTimeout: 15000, headersTimeout: 10000 },
    async (req, res) => {
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:",
      )
      try {
        checkRequest(req, req.socket.localPort)
        if (!api) throw new ApiError(503, 'Aguarde o início do consultório.')
        const pathname = req.url.split('?')[0]
        if (req.method === 'GET' && pathname === '/api/calendar/callback') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          return res.end(
            '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Google Agenda</title><body><p role="status">Concluindo a conexão com o Google Agenda…</p><script src="/api/calendar/return.js"></script></body></html>',
          )
        }
        if (req.method === 'GET' && pathname === '/api/calendar/return.js') {
          const script = await readFile(
            new URL('./calendarReturn.js', import.meta.url),
          )
          res.writeHead(200, {
            'Content-Type': 'text/javascript; charset=utf-8',
          })
          return res.end(script)
        }
        if (req.method === 'GET' && !pathname.startsWith('/api/'))
          return await serve(pathname, res)
        const docRoute =
          /^\/api\/documents\/(report|receipt|care-plan|record)\/([\w-]{1,64})$/.exec(
            pathname,
          )
        if (req.method === 'GET' && (docRoute || pathname === '/api/export')) {
          const fullRecord = docRoute?.[1] === 'record'
          // O recurso é procurado apenas no consultório da conta autenticada.
          const {
            result: { data, revision, links, signed },
          } = await api(
            !docRoute ? 'archive' : fullRecord ? 'export' : 'me',
            req.headers.cookie,
            null,
          )
          if (
            (fullRecord || req.headers['x-fono-revision']) &&
            String(revision) !== req.headers['x-fono-revision']
          )
            throw new ApiError(
              409,
              'A versão do consultório mudou. Recarregue a página.',
            )
          if (!docRoute) {
            const archive = await exportClinic(data, fonts, links, signed)
            await api('file-ready', req.headers.cookie, {
              revision,
              event: { kind: 'archive' },
            })
            res.writeHead(200, {
              'Content-Type': 'application/zip',
              'Content-Disposition': 'attachment; filename="Consultorio.zip"',
            })
            return res.end(archive)
          }
          const items = {
            report: data.reports,
            receipt: data.billing?.receipts,
            'care-plan': data.carePlans,
          }[docRoute[1]]
          const id = docRoute[2]
          const record = fullRecord
            ? data.children.some((c) => c.id === id) && { kind: 'record', id }
            : items?.find((r) => r.id === id)
          if (!record) throw new ApiError(404, 'Documento indisponível.')
          const bytes = fullRecord
            ? await renderMedicalRecord(data, id, fonts, links)
            : await renderDocument(record, fonts)
          await api('file-ready', req.headers.cookie, {
            revision,
            event: {
              kind: fullRecord ? 'recordPdf' : 'documentPdf',
              childId: fullRecord ? id : record.childId,
              ref: id,
            },
          })
          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Disposition':
              'attachment; filename="' + documentName(record) + '"',
          })
          return res.end(bytes)
        }
        if (routes.get(pathname) !== req.method)
          throw new ApiError(404, 'Operação indisponível.')
        const small =
          pathname === '/api/counts/access' ||
          pathname.startsWith('/api/audit/') ||
          pathname.startsWith('/api/portal/') ||
          pathname.startsWith('/api/family/') ||
          pathname.startsWith('/api/signatures/') ||
          pathname.startsWith('/api/calendar/')
        const body =
          req.method === 'GET'
            ? null
            : await bodyOf(
                req,
                small ||
                  (pathname.startsWith('/api/team/') &&
                    pathname !== '/api/team/apply')
                  ? 8192
                  : maxBytes,
              )
        const { result, cookie } = await api(
          pathname.slice(5),
          req.headers.cookie,
          body,
          'http://' + req.headers.host,
        )
        if (cookie) res.setHeader('Set-Cookie', cookie)
        json(res, 200, result)
      } catch (error) {
        if (res.writableEnded || res.destroyed) return
        if (error instanceof ApiError)
          json(res, error.status, { error: error.message })
        else
          json(res, 500, {
            error:
              'Não foi possível concluir a operação local. Tente novamente.',
          })
      }
    },
  )
  // Reservar a porta antes de tocar nos dados impede que um segundo npm start
  // abra o mesmo diretório do PostgreSQL durante o uso.
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  let db
  try {
    db = await openDatabase(directory)
    api = createApi(db, clock, google, signing)
  } catch (error) {
    server.close()
    throw error
  }
  let closing
  return {
    db,
    url: 'http://127.0.0.1:' + server.address().port,
    close() {
      closing ??= new Promise((resolve) => server.close(resolve)).then(() =>
        db.close(),
      )
      return closing
    },
  }
}

if (import.meta.main) {
  try {
    const app = await startLocal()
    console.log('Fono infantil • Demonstração local em ' + app.url)
    process.once('SIGINT', app.close)
    process.once('SIGTERM', app.close)
  } catch {
    console.error(
      'Falha ao iniciar. Verifique a porta 3210 e o acesso à pasta data.',
    )
    process.exitCode = 1
  }
}
