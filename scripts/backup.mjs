import { createHash } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDatabase } from '../server/database.mjs'
import { validateClinic } from '../src/clinic.ts'

const format = 'fono-local-1'
class BackupError extends Error {}

async function directory(path) {
  if (!(await lstat(resolve(path))).isDirectory())
    throw new BackupError('Escolha uma pasta local sem link simbólico.')
  return realpath(path)
}

async function stopped(root) {
  try {
    await lstat(join(root, 'postmaster.pid'))
    throw new BackupError(
      'Banco em uso ou encerrado de forma incompleta. Encerre o servidor normalmente.',
    )
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (
    !(await lstat(join(root, 'PG_VERSION'))).isFile() ||
    !(await lstat(join(root, 'global'))).isDirectory() ||
    !(await lstat(join(root, 'global', 'pg_control'))).isFile()
  )
    throw new BackupError('Banco local incompleto.')
  return (await lstat(root, { bigint: true })).mtimeNs
}

// Só a pasta que acabamos de criar pode ser removida ao interromper a operação.
async function withNewDirectory(source, destination, run) {
  const path = resolve(destination)
  const target = join(await realpath(dirname(path)), basename(path))
  if (target === source || target.startsWith(source + sep))
    throw new BackupError('O destino deve ficar fora da origem.')
  // Também impedir que uma restauração crie arquivos dentro de outro banco.
  for (
    let parent = dirname(target);
    parent !== dirname(parent);
    parent = dirname(parent)
  ) {
    try {
      await lstat(join(parent, 'PG_VERSION'))
      throw new BackupError(
        'Escolha um destino fora de qualquer banco existente.',
      )
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  try {
    await mkdir(target, { mode: 0o700 })
  } catch (error) {
    if (error.code === 'EEXIST')
      throw new BackupError(
        'A pasta de destino já existe. Escolha um nome novo.',
      )
    throw error
  }
  try {
    return await run(target)
  } catch (error) {
    await rm(target, { recursive: true, force: true })
    throw error
  }
}

// A soma cobre também os nomes relativos e as pastas vazias.
// Nenhum caminho do manifesto é usado para gravar arquivos.
async function fingerprint(root) {
  const hash = createHash('sha256')
  async function walk(folder) {
    for (const name of (await readdir(folder)).sort()) {
      const file = join(folder, name)
      const entry = await lstat(file)
      if (entry.isDirectory()) {
        hash.update(JSON.stringify(['dir', name]))
        await walk(file)
        hash.update('end')
      } else if (entry.isFile()) {
        hash.update(JSON.stringify(['file', name, entry.size]))
        for await (const chunk of createReadStream(file)) hash.update(chunk)
      } else
        throw new BackupError(
          'A pasta contém um link simbólico ou arquivo especial.',
        )
    }
  }
  await walk(root)
  return hash.digest('hex')
}

async function copyTree(source, target) {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name),
      to = join(target, entry.name)
    if (entry.isDirectory()) {
      await mkdir(to, { mode: 0o700 })
      await copyTree(from, to)
    } else if (entry.isFile()) {
      await copyFile(from, to, constants.COPYFILE_EXCL)
      await chmod(to, 0o600)
    } else
      throw new BackupError(
        'A pasta contém um link simbólico ou arquivo especial.',
      )
  }
}

export async function createBackup(source, destination) {
  const origin = await directory(source)
  const before = await stopped(origin)
  await withNewDirectory(origin, destination, async (target) => {
    const dbPath = join(target, 'banco')
    await mkdir(dbPath, { mode: 0o700 })
    await copyTree(origin, dbPath)
    const digest = await fingerprint(dbPath)
    if (
      (await fingerprint(origin)) !== digest ||
      (await stopped(origin)) !== before
    )
      throw new BackupError(
        'A origem mudou durante a cópia. Encerre o servidor e tente novamente.',
      )
    await writeFile(
      join(target, 'manifesto.json'),
      JSON.stringify({ format, created: new Date().toISOString(), digest }),
      { flag: 'wx', mode: 0o600 },
    )
  })
}

export async function restoreBackup(source, destination) {
  const origin = await directory(source)
  const manifest = join(origin, 'manifesto.json')
  if (!(await lstat(manifest)).isFile())
    throw new BackupError('Manifesto de backup inválido.')
  const { format: version, digest } = JSON.parse(
    await readFile(manifest, 'utf8'),
  )
  if (version !== format || !/^[a-f0-9]{64}$/.test(digest))
    throw new BackupError('Manifesto de backup inválido.')
  const saved = await directory(join(origin, 'banco'))
  await stopped(saved)
  await withNewDirectory(origin, destination, async (target) => {
    await copyTree(saved, target)
    if ((await fingerprint(target)) !== digest)
      throw new BackupError('Falha na verificação de integridade do backup.')
    await stopped(target)
    const db = await openDatabase(target)
    try {
      await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          'SELECT c.payload FROM accounts a LEFT JOIN clinics c ON a.id=c.owner',
        )
        for (const { payload } of rows) validateClinic(payload, payload)
        const invalid = await tx.query(
          "SELECT 1 FROM signed_documents WHERE encode(sha256(bytes),'hex') <> signed_digest LIMIT 1",
        )
        if (invalid.rows.length)
          throw new BackupError('Via assinada inconsistente.')
        await tx.exec(
          `SET LOCAL fono.restoring='yes';
           DELETE FROM access_tokens;
           DELETE FROM count_keys;
           UPDATE family_links SET revoked = true WHERE NOT revoked;
           UPDATE team_members SET status='revoked', digest=NULL,
             revoked_at=(extract(epoch FROM clock_timestamp())*1000)::bigint
             WHERE status IN ('pending','active');
           UPDATE google_calendars SET credential=NULL, busy='[]', synced_at=NULL;
           INSERT INTO audit_events(owner,occurred_at,actor_role,kind)
             SELECT owner,(extract(epoch FROM clock_timestamp())*1000)::bigint,'system','restored' FROM clinics;`,
        )
      })
    } finally {
      await db.close()
    }
  })
}

if (import.meta.main) {
  const [mode, first, second, ...extra] = process.argv.slice(2)
  try {
    if (mode === 'criar' && first && !second) {
      await createBackup(
        fileURLToPath(new URL('../data', import.meta.url)),
        first,
      )
      console.log('Backup local criado e conferido.')
    } else if (mode === 'restaurar' && first && second && !extra.length) {
      await restoreBackup(first, second)
      console.log(
        'Restauração concluída em outra pasta. Sessões encerradas e links revogados na cópia.',
      )
    } else
      throw new BackupError(
        'Use criar <destino> ou restaurar <backup> <destino>.',
      )
  } catch (error) {
    console.error(
      error instanceof BackupError
        ? error.message
        : error.code === 'ENOENT'
          ? 'Confira a origem e crie a pasta que receberá o novo diretório.'
          : 'Não foi possível concluir a operação. Confira as permissões, o espaço disponível e a origem.',
    )
    process.exitCode = 1
  }
}
