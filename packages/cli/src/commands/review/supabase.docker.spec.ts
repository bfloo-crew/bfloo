// `bfloo review` on Supabase's own image, started by the CLI from the config's `image` key, against
// real docker and a git repository of its own: the image starts and is ready (the CLI refuses a
// run that is not ready within its limit); migrations that refer to `auth.users`, turn on
// row-level security with a policy that calls `auth.uid()` and add a `citext` column after
// `CREATE EXTENSION … SCHEMA extensions` replay on it; the review passes, says the image the
// config gave in its footer, compares no table of `auth`, `storage` or `vault`, records those
// schemas as not compared and the foreign key and the column type as references the change adds;
// and the replay reads as the image's `postgres` role, which is no superuser there. It runs only
// where BFLOO_TEST_SUPABASE=1 is set, and otherwise is skipped and listed after the run: no CI run
// pulls the image (docs/testing/README.md, "Supabase's image"). CI proves the same paths on the
// plain image, with a hand-made `auth` schema, in command.integration.spec.ts. Its image is the
// one the harness's supabase.Dockerfile pins, and the container is removed when the review ends.

import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { Progress } from '@bfloo/terminal';
import { createRepo, describeOptIn, git, tempFolder } from '@bfloo/test-harness';

import { runDocker } from '../../lib/docker.ts';
import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import { dockerShell, throwawayContainers } from '../../test/docker.fixtures.ts';
import { recordedProgress } from '../../test/progress.fixtures.ts';
import {
  PLATFORM_BASE,
  PLATFORM_MIGRATION,
  PLATFORM_REFERENCES,
  SUPABASE_IMAGE,
  SUPABASE_MAJOR
} from '../../test/supabase.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// The variable that makes the suite run, set to 1 by the person who runs it
const SUPABASE_VARIABLE = 'BFLOO_TEST_SUPABASE';

// The time the test may take: the image pulled, started and ready, two replays and the reads
const WHOLE_RUN = 600_000;

// The test migrator, then the script that writes down the role it ran as, run with the bun that
// runs the tests, by absolute paths; the role goes to the file $ROLE
const MIGRATE = [
  `"${process.execPath}" "${join(import.meta.dirname, '../../test/migrator.fixtures.ts')}"`,
  `"${process.execPath}" "${join(import.meta.dirname, '../../test/role.fixtures.ts')}"`
].join(' && ');

// The project's config: one database on the `public` schema, on the pinned image and the major
// its tag says
const CONFIG = [
  'databases:',
  '  main:',
  '    schemas: [public]',
  `    version: ${SUPABASE_MAJOR}`,
  `    image: ${SUPABASE_IMAGE}`,
  'environments:',
  '  local:',
  '    connections:',
  '      main: { url: { env: DATABASE_URL } }',
  ''
].join('\n');

// A repository whose `main~1` holds the config and the base migration and `main` the platform's
// migration
function platformProject(): string {
  const repo = createRepo();
  const commit = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'commit');
  };
  commit('bfloo/config.yaml', CONFIG);
  commit('migrations/001.sql', PLATFORM_BASE);
  commit('migrations/002.sql', PLATFORM_MIGRATION);
  return repo;
}

// A progress that records the milliseconds the throwaway took to start, from its first task's
// start to the task's success, the image ready; read once the review has ended
function timedStart() {
  const shown = recordedProgress();
  const stamps: { began?: number; ready?: number } = {};
  return {
    stamps,
    start: (options?: Parameters<typeof shown.start>[0]): Progress => {
      const progress = shown.start(options);
      return {
        ...progress,
        task: (text, label) => {
          const task = progress.task(text, label);
          if (stamps.began !== undefined) {
            return task;
          }
          stamps.began = performance.now();
          return {
            ...task,
            succeed: (done) => {
              stamps.ready = performance.now();
              task.succeed(done);
            }
          };
        }
      };
    }
  };
}

describeOptIn(SUPABASE_VARIABLE, "bfloo review on Supabase's own image", () => {
  test(
    'replays migrations that refer to auth.users, use auth.uid() and add a citext column, and compares no table of the platform',
    async () => {
      // 1. The image on this machine, pulled first so the time to be ready leaves the pull out
      await runDocker(['pull', SUPABASE_IMAGE], { env: dockerShell(), timeLimit: 300_000 });

      // 2. The review, run as a person runs it: the CLI starts the container the config's image
      // names, and the migrate command is given its address
      const folder = tempFolder();
      const files = { ROLE: join(folder, 'role'), RECORD: join(folder, 'record.json') };
      const shown = timedStart();
      const ran = await run(
        [
          'review',
          '--base',
          'main~1',
          '--head',
          'main',
          '--migrate',
          MIGRATE,
          '--record',
          files.RECORD
        ],
        COMMANDS,
        {
          cwd: platformProject(),
          shell: { ...dockerShell(), ROLE: files.ROLE },
          progress: shown.start
        }
      );
      const stdout = render(ran.stdout, 0);
      const record = JSON.parse(readFileSync(files.RECORD, 'utf8'));
      const readyMs = (shown.stamps.ready ?? Number.NaN) - (shown.stamps.began ?? Number.NaN);
      console.log(`Supabase's image was ready in ${(readyMs / 1000).toFixed(1)} seconds`);

      // 3. The review passed, and its footer says the image the config gave (the text wraps, so
      // its whitespace is collapsed first)
      expect(render(ran.stderr, 0)).toBe('');
      expect(ran.exitCode).toBe(0);
      expect(stdout).toStartWith('bfloo review · passed · ');
      expect(stdout.replace(/\s+/g, ' ')).toContain(
        `on the image ${SUPABASE_IMAGE} (bfloo/config.yaml)`
      );

      // 4. No table of the platform is compared: the changes hold the pull request's table alone
      expect(record.changes).toMatchObject([{ type: 'table-added', table: { name: 'profiles' } }]);
      expect(JSON.stringify([record.changes, record.left_out])).not.toMatch(
        /"(auth|storage|vault)"/
      );
      expect(record.schemas.compared).toEqual(['public']);
      expect(record.schemas.not_compared).toEqual(
        expect.arrayContaining(['auth', 'extensions', 'storage', 'vault'])
      );

      // 5. The foreign key to auth.users and the citext column type, each a reference added
      expect(record.references).toEqual(PLATFORM_REFERENCES);

      // 6. The replay ran as the image's `postgres` role, which is no superuser on this image
      expect(readFileSync(files.ROLE, 'utf8').trim()).toBe('postgres f');

      // 7. No container is left
      expect(await throwawayContainers()).toEqual([]);
    },
    WHOLE_RUN
  );
});
