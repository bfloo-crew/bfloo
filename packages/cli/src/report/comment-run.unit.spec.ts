// `runLines`: how the review was run, one fact a line: the PostgreSQL and where its major came from,
// the image and its digest or the database given, the schemas compared, the two commits and the
// Bfloo CLI's version, for each way a run can be made (as of 2026-11-30)

import { describe, expect, test } from 'bun:test';

import { IMAGE_DIGEST, recordOf, revision, STARTED_RUN } from '../review/review.fixtures.ts';
import type { RecordRun, ReviewRecord } from '../review/types.ts';
import { NO_PLACE } from './comment-place.ts';
import { runLines, type RunWords } from './comment-run.ts';

// The head commit of the record the lines are told of
const HEAD = 'f1e68391e4e1faeadc5401d6904163e463d49256';

// The base commit of that record, where the head branched off
const BASE = '3fddeb138b6f1ffa4714bd3f1cdcf6549d6f4719';

// The repository's address
const REPOSITORY = 'https://github.com/bfloo-crew/bfloo';

// The config's link at the head commit
const CONFIG = `[\`bfloo/config.yaml\`](${REPOSITORY}/blob/${HEAD}/bfloo/config.yaml)`;

// A record of a run made as given, on PostgreSQL 18.7 at the two commits
function recordFor(run: Partial<RecordRun>): ReviewRecord {
  return recordOf({
    version: '0.1.0',
    engineVersion: '18.7',
    head: revision('feat/x', HEAD),
    base: revision('main', BASE),
    run: { ...STARTED_RUN, ...run }
  });
}

// The words with the names of the branches and the repository's address
const NAMED: RunWords = {
  names: { headBranch: 'step-2', baseBranch: 'main', repositoryUrl: REPOSITORY },
  notes: { variable: 'BFLOO_REPLAY_DATABASE_URL' },
  place: NO_PLACE
};

// The words with nothing told beyond the record
const BARE: RunWords = { names: {}, notes: {}, place: NO_PLACE };

describe('runLines', () => {
  test('tells a run in the config’s version and image, each with its digest and link', () => {
    const lines = runLines(
      recordFor({
        majorFrom: 'config',
        image: { name: 'timescale/timescaledb:2.32.1-pg18', digest: IMAGE_DIGEST, from: 'config' }
      }),
      NAMED
    );

    expect(lines).toEqual([
      `- PostgreSQL 18.7, from \`version\` in ${CONFIG}`,
      `- Image \`timescale/timescaledb:2.32.1-pg18\` (\`sha256:cccccccccccc…\`), from \`image\` in ${CONFIG}`,
      `- Schemas compared, from \`schemas\` in ${CONFIG}`,
      `- Commits [\`f1e6839\`](${REPOSITORY}/commit/${HEAD}), the tip of \`step-2\`, and [\`3fddeb1\`](${REPOSITORY}/commit/${BASE}), where it branched off \`main\``,
      '- Bfloo CLI 0.1.0'
    ]);
  });

  test('says the Bfloo CLI’s default and the image it pins for a run nothing chose', () => {
    const lines = runLines(recordFor({}), BARE);

    expect(lines[0]).toBe("- PostgreSQL 18.7, the Bfloo CLI's default");
    expect(lines[1]).toBe(
      '- Image `postgres:16` (`sha256:cccccccccccc…`), the image the Bfloo CLI pins'
    );
  });

  test('says the options when they chose the version and the image', () => {
    const lines = runLines(
      recordFor({
        majorFrom: 'option',
        image: { name: 'postgres:17', digest: IMAGE_DIGEST, from: 'option' }
      }),
      BARE
    );

    expect(lines.slice(0, 2)).toEqual([
      '- PostgreSQL 18.7, from `--engine-version`',
      '- Image `postgres:17` (`sha256:cccccccccccc…`), from `--engine-image`'
    ]);
  });

  test('leaves out the digest after a name that already holds the whole of it', () => {
    const pinned = `postgres:16-alpine@${IMAGE_DIGEST}`;
    const lines = runLines(
      recordFor({ image: { name: pinned, digest: IMAGE_DIGEST, from: 'pinned' } }),
      BARE
    );

    expect(lines[1]).toBe(`- Image \`${pinned}\`, the image the Bfloo CLI pins`);
  });

  test('says the digest after a name that has none, or another one', () => {
    const other = `sha256:${'d'.repeat(64)}`;
    const lines = runLines(
      recordFor({ image: { name: `postgres:16@${other}`, digest: IMAGE_DIGEST, from: 'pinned' } }),
      BARE
    );

    expect(lines[1]).toBe(
      `- Image \`postgres:16@${other}\` (\`sha256:cccccccccccc…\`), the image the Bfloo CLI pins`
    );
  });

  test('leaves out the digest when Docker did not say it', () => {
    const lines = runLines(
      recordFor({ image: { name: 'postgres:16', digest: null, from: 'pinned' } }),
      BARE
    );

    expect(lines[1]).toBe('- Image `postgres:16`, the image the Bfloo CLI pins');
  });

  test('says the database given, and the version it has, naming the variable', () => {
    const lines = runLines(recordFor({ majorFrom: 'database', image: null, database: 'given' }), {
      ...BARE,
      notes: { variable: 'BFLOO_REPLAY_DATABASE_URL' }
    });

    expect(lines.slice(0, 2)).toEqual([
      '- PostgreSQL 18.7, the version of the database given in `BFLOO_REPLAY_DATABASE_URL`',
      '- On the database given in `BFLOO_REPLAY_DATABASE_URL`'
    ]);
  });

  test('says the database given without a variable when the run is not told it', () => {
    const lines = runLines(
      recordFor({ majorFrom: 'database', image: null, database: 'given' }),
      BARE
    );

    expect(lines.slice(0, 2)).toEqual([
      '- PostgreSQL 18.7, the version of the database given',
      '- On the database given'
    ]);
  });

  test('says the image the config names that a given database did not use, and for which databases', () => {
    const lines = runLines(recordFor({ image: null, database: 'given' }), {
      ...NAMED,
      notes: {
        variable: 'BFLOO_REPLAY_DATABASE_URL',
        imageNotUsed: {
          image: 'supabase/postgres:17.12.0.002',
          databases: ['main', 'staging', 'edge'],
          variable: 'BFLOO_REPLAY_DATABASE_URL'
        }
      }
    });

    expect(lines[1]).toBe('- On the database given in `BFLOO_REPLAY_DATABASE_URL`');
    expect(lines[2]).toBe(
      `- Image \`supabase/postgres:17.12.0.002\` not used: \`image\` in ${CONFIG} names it for \`main\`, \`staging\` and \`edge\`, but a database was given`
    );
  });

  test('says one database the image is named for without a list', () => {
    const lines = runLines(recordFor({ image: null, database: 'given' }), {
      ...BARE,
      notes: { imageNotUsed: { image: 'postgres:17', databases: ['main'], variable: 'V' } }
    });

    expect(lines[2]).toContain('names it for `main`, but a database was given');
  });

  test('names the commits alone, linked, when the run was given no branch', () => {
    const lines = runLines(recordFor({}), {
      ...BARE,
      names: { repositoryUrl: REPOSITORY }
    });

    expect(lines[3]).toBe(
      `- Commits [\`f1e6839\`](${REPOSITORY}/commit/${HEAD}) and [\`3fddeb1\`](${REPOSITORY}/commit/${BASE})`
    );
  });

  test('names the commits as seven characters in code spans, unlinked, when no repository is known', () => {
    expect(runLines(recordFor({}), BARE)[3]).toBe('- Commits `f1e6839` and `3fddeb1`');
  });

  test('names one branch when only one was given', () => {
    expect(runLines(recordFor({}), { ...BARE, names: { headBranch: 'step-2' } })[3]).toBe(
      '- Commits `f1e6839`, the tip of `step-2`, and `3fddeb1`'
    );
    expect(runLines(recordFor({}), { ...BARE, names: { baseBranch: 'main' } })[3]).toBe(
      '- Commits `f1e6839` and `3fddeb1`, where it branched off `main`'
    );
  });

  test('names the config by its path alone, in a code span, when no repository is known', () => {
    const lines = runLines(recordFor({ majorFrom: 'config' }), BARE);

    expect(lines[0]).toBe('- PostgreSQL 18.7, from `version` in `bfloo/config.yaml`');
  });

  test('links the config of a project in a folder at its path from the repository’s root', () => {
    const lines = runLines(recordFor({ majorFrom: 'config' }), {
      ...NAMED,
      place: { database: null, folder: 'apps/api' }
    });

    expect(lines[0]).toBe(
      `- PostgreSQL 18.7, from \`version\` in [\`apps/api/bfloo/config.yaml\`](${REPOSITORY}/blob/${HEAD}/apps/api/bfloo/config.yaml)`
    );
  });

  test('names the Bfloo CLI’s version last, made safe', () => {
    expect(runLines(recordFor({}), BARE).at(-1)).toBe('- Bfloo CLI 0.1.0');
    expect(
      runLines(recordOf({ version: '1.0.0 <b>*', run: { ...STARTED_RUN } }), BARE).at(-1)
    ).toBe('- Bfloo CLI 1.0.0 \\<b\\>\\*');
  });
});
