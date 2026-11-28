// Test only: what the specs of a project on Supabase's platform share: the image the one local spec
// starts, read from the harness's supabase.Dockerfile (commands/review/supabase.docker.spec.ts,
// test/supabase-image.unit.spec.ts), and the migrations that spec and the review command's
// integration spec both replay, so CI proves on the plain image the paths the local spec proves on
// Supabase's (commands/review/command.integration.spec.ts)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The harness's Dockerfile, which pins Supabase's image
const DOCKERFILE = join(import.meta.dirname, '../../../test-harness/supabase.Dockerfile');

// What the Dockerfile's one `FROM` line reads as: Supabase's image, a tag and a digest
const FROM_LINE = /^FROM\s+(supabase\/postgres:\d+(?:\.\d+)+@sha256:[0-9a-f]{64})\s*$/m;

/**
 * Reads the image the harness's Dockerfile pins for the Supabase spec, so its tag is written in one
 * place.
 *
 * @param text - The Dockerfile's text.
 * @returns The image, such as `supabase/postgres:17.12.0.002@sha256:…`.
 * @throws {Error} When the Dockerfile has no `FROM supabase/postgres:<tag>@sha256:<digest>` line.
 */
export function supabaseImageFrom(text: string): string {
  // The image of the FROM line, which the pattern holds to Supabase's name, a tag and a digest
  const image = FROM_LINE.exec(text)?.[1];
  if (image === undefined) {
    throw new Error(
      'supabase.Dockerfile has no line FROM supabase/postgres:<tag>@sha256:<64 hexadecimal digits>.'
    );
  }
  return image;
}

/** Supabase's image, pinned by digest in the harness's supabase.Dockerfile. */
export const SUPABASE_IMAGE: string = supabaseImageFrom(readFileSync(DOCKERFILE, 'utf8'));

/**
 * The PostgreSQL major Supabase's image runs, read from its tag (`17` for `17.12.0.002`), which the
 * spec's config says in `version` so a newer tag changes both together (as of 2026-11-28).
 */
export const SUPABASE_MAJOR: number = Number(
  /^supabase\/postgres:(\d+)\./.exec(SUPABASE_IMAGE)?.[1]
);

/** The pull request's base migration of a platform project: a table of the app's own. */
export const PLATFORM_BASE = 'CREATE TABLE notes (id integer PRIMARY KEY);';

/**
 * The pull request's migration of a platform project, as a Supabase team writes it: a `profiles`
 * table whose id is a foreign key to `auth.users(id)`, row-level security on it, a policy that
 * calls `auth.uid()`, and a `citext` column after the extension is created in `extensions`.
 */
export const PLATFORM_MIGRATION = [
  'CREATE TABLE profiles (id uuid PRIMARY KEY REFERENCES auth.users (id));',
  'ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;',
  'CREATE POLICY own_profile ON profiles USING (id = auth.uid());',
  'CREATE EXTENSION IF NOT EXISTS citext SCHEMA extensions;',
  'ALTER TABLE profiles ADD COLUMN handle extensions.citext;'
].join('\n');

/**
 * What a plain image is given in place of the platform: the `auth` schema with `users` and `uid()`
 * (as Supabase's has them), and the `extensions` schema the extension goes into.
 */
export const PLATFORM_STAND_IN = [
  'CREATE SCHEMA auth;',
  'CREATE TABLE auth.users (id uuid PRIMARY KEY);',
  "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';",
  'CREATE SCHEMA extensions;'
].join('\n');

/**
 * The references the migration adds, as the record holds them: the foreign key to `auth.users`
 * and the `citext` column's type, each added by the pull request.
 */
export const PLATFORM_REFERENCES = [
  {
    target: { schema: 'auth', name: ['users', 'id'] },
    from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
    kind: 'foreign_key',
    added: true
  },
  {
    target: { schema: 'extensions', name: ['citext'] },
    from: { schema: 'public', table: 'profiles', columns: ['handle'], name: null },
    kind: 'column_type',
    added: true
  }
];
