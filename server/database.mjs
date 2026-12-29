import { PGlite } from '@electric-sql/pglite'
import { mkdir } from 'node:fs/promises'

// Apenas as rotinas de autenticação utilizam a conexão administrativa.
// Cada consulta aos consultórios ocorre em uma transação com papel restrito.
const schema = `
  DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='fono_app') THEN
      CREATE ROLE fono_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='fono_portal') THEN
      CREATE ROLE fono_portal NOLOGIN NOSUPERUSER NOBYPASSRLS;
    END IF;
  END $$;
  CREATE TABLE IF NOT EXISTS accounts (
    id uuid PRIMARY KEY,
    email text NOT NULL UNIQUE,
    salt text NOT NULL,
    verifier text NOT NULL
  );
  CREATE TABLE IF NOT EXISTS access_tokens (
    digest text PRIMARY KEY,
    owner uuid NOT NULL REFERENCES accounts(id),
    expires_at bigint NOT NULL
  );
  CREATE INDEX IF NOT EXISTS valid_until ON access_tokens(expires_at);
  -- A revisão vem de uma sequência comum para não coincidir ao trocar de conta.
  CREATE SEQUENCE IF NOT EXISTS clinic_revision MAXVALUE 9007199254740991;
  CREATE TABLE IF NOT EXISTS clinics (
    owner uuid PRIMARY KEY REFERENCES accounts(id),
    revision bigint NOT NULL DEFAULT nextval('clinic_revision'),
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object')
  );
  -- Cada linha é um consultório. Na versão 0.3 o campo billing não existia.
  CREATE OR REPLACE FUNCTION public.valid_clinic_billing(doc jsonb)
  RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $billing$
    SELECT CASE
      WHEN NOT (doc ? 'billing') THEN true
      WHEN jsonb_typeof(doc->'billing'->'receipts') IS DISTINCT FROM 'array'
        OR jsonb_typeof(doc->'billing'->'allocations') IS DISTINCT FROM 'array' THEN false
      ELSE
        -- A posição no histórico é o número do recibo, a partir de 1.
        (SELECT count(*) = count(DISTINCT receipt->>'paymentId') FILTER (
           WHERE receipt->'number' = to_jsonb(position_no)
             AND jsonb_typeof(receipt->'paymentId') = 'string'
             AND btrim(receipt->>'paymentId') <> ''
         )
         FROM jsonb_array_elements(doc->'billing'->'receipts')
           WITH ORDINALITY AS receipts(receipt, position_no))
        AND
        (SELECT count(*) = count(DISTINCT allocation->>'visitId') FILTER (
           WHERE jsonb_typeof(allocation->'visitId') = 'string'
             AND btrim(allocation->>'visitId') <> ''
         )
         FROM jsonb_array_elements(doc->'billing'->'allocations') AS allocations(allocation))
    END
  $billing$;
  DO $$ BEGIN
    IF NOT EXISTS (
      SELECT FROM pg_constraint
      WHERE conrelid='public.clinics'::regclass AND conname='clinics_billing_integrity'
    ) THEN
      ALTER TABLE public.clinics ADD CONSTRAINT clinics_billing_integrity
        CHECK (public.valid_clinic_billing(payload) IS TRUE);
    END IF;
  END $$;
  -- Vínculos por consultório e conta Google. A credencial cifrada e a
  -- disponibilidade nunca entram no documento clínico ou no portal.
  CREATE TABLE IF NOT EXISTS google_calendars (
    owner uuid NOT NULL REFERENCES clinics(owner),
    subject text NOT NULL,
    credential text,
    label text NOT NULL DEFAULT 'Ocupado',
    links jsonb NOT NULL DEFAULT '[]',
    busy jsonb NOT NULL DEFAULT '[]',
    synced_at bigint,
    PRIMARY KEY (owner, subject)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS connected_calendar
    ON google_calendars(owner) WHERE credential IS NOT NULL;
  GRANT SELECT, INSERT, UPDATE ON google_calendars TO fono_app;
  -- O PDF assinado é uma via imutável e não volta pelo formulário clínico.
  CREATE TABLE IF NOT EXISTS signed_documents (
    owner uuid NOT NULL REFERENCES clinics(owner),
    id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('report','receipt','care-plan','record')),
    document_id text NOT NULL,
    code text NOT NULL CHECK (code ~ '^[A-F0-9]{12}$'),
    source_digest text NOT NULL,
    signed_digest text NOT NULL,
    created_at bigint NOT NULL,
    certificate text NOT NULL,
    fingerprint text NOT NULL,
    valid_until text NOT NULL,
    bytes bytea NOT NULL,
    PRIMARY KEY (owner, id),
    UNIQUE (owner, code),
    UNIQUE (owner, kind, document_id, source_digest)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_signed_issue
    ON signed_documents(owner,kind,document_id) WHERE kind <> 'record';
  GRANT SELECT, INSERT ON signed_documents TO fono_app;
  CREATE TABLE IF NOT EXISTS operations (
    owner uuid NOT NULL REFERENCES clinics(owner),
    op_id varchar(128) NOT NULL,
    digest text NOT NULL,
    revision bigint NOT NULL,
    PRIMARY KEY (owner, op_id)
  );
  -- Uma resposta não altera o documento clínico nem a revisão de um rascunho aberto.
  CREATE TABLE IF NOT EXISTS family_links (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    owner uuid NOT NULL REFERENCES clinics(owner),
    visit_id varchar(64) NOT NULL,
    child_id varchar(64) NOT NULL,
    digest text UNIQUE NOT NULL,
    child_name text NOT NULL,
    professional text NOT NULL,
    profession text NOT NULL,
    task jsonb NOT NULL,
    created_at bigint NOT NULL,
    expires_at bigint NOT NULL CHECK (expires_at > created_at),
    revoked boolean NOT NULL DEFAULT false,
    response varchar(300),
    responded_at bigint,
    CHECK ((response IS NULL) = (responded_at IS NULL))
  );
  CREATE INDEX IF NOT EXISTS family_by_owner ON family_links(owner, created_at DESC, seq DESC);
  -- Até a versão 0.7 o acesso era por sessão. Os links antigos não identificam
  -- um responsável e continuam válidos até a expiração ou substituição.
  ALTER TABLE family_links
    ADD COLUMN IF NOT EXISTS guardian_id varchar(64),
    ADD COLUMN IF NOT EXISTS guardian_name text,
    ADD COLUMN IF NOT EXISTS opened_at bigint;
  CREATE UNIQUE INDEX IF NOT EXISTS family_active_recipient
    ON family_links(owner,visit_id,guardian_id) NULLS NOT DISTINCT WHERE NOT revoked;
  DROP INDEX IF EXISTS family_per_visit;
  GRANT USAGE ON SCHEMA public TO fono_app, fono_portal;
  GRANT SELECT, INSERT, UPDATE(revoked) ON family_links TO fono_app;
  GRANT SELECT(child_name, professional, profession, task, expires_at, responded_at),
    UPDATE(response, responded_at, opened_at) ON family_links TO fono_portal;

  -- A abertura não dá ao portal permissão para ler o responsável ou a data.
  -- O primeiro registro fica fixo, inclusive sob consultas concorrentes.
  CREATE OR REPLACE FUNCTION public.first_family_opening()
  RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $body$
  BEGIN
    IF OLD.guardian_id IS NULL OR OLD.opened_at IS NOT NULL THEN
      RETURN NULL;
    END IF;
    NEW.opened_at := nullif(current_setting('fono.family_time', true),'')::bigint;
    RETURN NEW;
  END
  $body$;
  CREATE OR REPLACE TRIGGER on_first_opening
    BEFORE UPDATE OF opened_at ON family_links
    FOR EACH ROW EXECUTE FUNCTION public.first_family_opening();

  -- Inativar a ficha ou retirar o consentimento cancela os links no mesmo
  -- salvamento. A reativação exige outro link. O retorno anterior permanece.
  CREATE OR REPLACE FUNCTION public.revoke_family_links()
  RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $body$
  BEGIN
    UPDATE public.family_links AS link SET revoked = true
    WHERE owner=NEW.owner AND NOT revoked AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(NEW.payload->'children') AS child
      WHERE child->>'id'=link.child_id AND jsonb_typeof(child->'consent')='object'
        AND coalesce(child->>'status', 'active')='active'
        AND child->>'archivedAt' IS NULL
        AND (link.guardian_id IS NULL OR EXISTS (
          SELECT FROM jsonb_array_elements(child->'guardians') AS guardian
          WHERE guardian->>'id'=link.guardian_id
        ))
    );
    RETURN NEW;
  END
  $body$;
  CREATE OR REPLACE TRIGGER on_clinic_consent_change
    AFTER UPDATE OF payload ON clinics
    FOR EACH ROW WHEN ((OLD.payload->'children') IS DISTINCT FROM (NEW.payload->'children'))
    EXECUTE FUNCTION public.revoke_family_links();

  GRANT USAGE ON SEQUENCE clinic_revision TO fono_app;
  GRANT SELECT, INSERT ON clinics, operations TO fono_app;
  GRANT UPDATE(revision, payload) ON clinics TO fono_app;
  ${[
    'clinics',
    'operations',
    'family_links',
    'google_calendars',
    'signed_documents',
  ]
    .map(
      (table) => `
    ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
    ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS own_rows ON ${table};
    CREATE POLICY own_rows ON ${table} FOR ALL TO fono_app
      USING (owner = nullif(current_setting('fono.owner', true), '')::uuid)
      WITH CHECK (owner = nullif(current_setting('fono.owner', true), '')::uuid);
  `,
    )
    .join('\n')}
  -- O papel do portal não tem acesso ao consultório, ao histórico de
  -- comentários, ao identificador da sessão ou ao resumo do token.
  DROP POLICY IF EXISTS valid_link ON family_links;
  CREATE POLICY valid_link ON family_links FOR ALL TO fono_portal
    USING (
      NOT revoked AND digest=current_setting('fono.family_digest', true)
      AND expires_at > nullif(current_setting('fono.family_time', true),'')::bigint
    );
`

export async function openDatabase(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const db = new PGlite(directory)
  try {
    await db.transaction((tx) => tx.exec(schema))
    return db
  } catch (error) {
    await db.close()
    throw error
  }
}

export async function asOwner(tx, owner) {
  await tx.exec('SET LOCAL ROLE fono_app')
  await tx.query("SELECT set_config('fono.owner', $1, true)", [owner])
}

export async function currentClinic(tx, owner) {
  const {
    rows: [row],
  } = await tx.query(
    'SELECT revision, payload AS data FROM clinics WHERE owner=$1',
    [owner],
  )
  return { revision: Number(row.revision), data: row.data }
}
