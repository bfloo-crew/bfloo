// `gateMajorNoteLine`: the note of a key a gate did not follow, a line of its own mark, its words
// and the link to every config option; `imageNotUsedLine`: the note of a configured image a given
// database made unused; `schemaTypoLines`: the line of each listed schema that no database has,
// and the link under them

import { describe, expect, test } from 'bun:test';

import { CONFIG_DOCS } from '../config/constants.ts';
import { render } from '../output/terminal.ts';
import { gateMajorNoteLine, imageNotUsedLine, schemaTypoLines } from './config-notes.ts';

// What a gate's note is told of: the config says 17 for `main`, and `production` runs 16
const NOTE = { configured: 17, running: 16, database: 'main', environment: 'production' };

describe('gateMajorNoteLine', () => {
  test('is the note mark, what the config says and the target runs, and the link', () => {
    expect(render([gateMajorNoteLine(NOTE, '0.0.0-dev')], 0)).toBe(
      `• bfloo/config.yaml says PostgreSQL 17 for main; production runs 16, which the gate replayed on. ${CONFIG_DOCS}\n`
    );
  });

  test('names the database and the environment it was given', () => {
    expect(
      render(
        [
          gateMajorNoteLine({ ...NOTE, database: 'analytics', environment: 'staging' }, '0.0.0-dev')
        ],
        0
      )
    ).toContain('for analytics; staging runs 16');
  });

  test('points at the page of every config option', () => {
    expect(gateMajorNoteLine(NOTE, '0.0.0-dev')).toContainEqual({
      link: CONFIG_DOCS,
      href: CONFIG_DOCS
    });
  });
});

describe('imageNotUsedLine', () => {
  test('is the note mark, the image and the databases, that the database given was used, and the link', () => {
    expect(
      render(
        [
          imageNotUsedLine(
            {
              image: 'supabase/postgres:17.12.0.002',
              databases: ['main'],
              variable: 'BFLOO_REPLAY_DATABASE_URL'
            },
            '0.0.0-dev'
          )
        ],
        0
      )
    ).toBe(
      `• bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used. ${CONFIG_DOCS}\n`
    );
  });
});

describe('schemaTypoLines', () => {
  test('is no lines when every listed schema is in a database', () => {
    expect(schemaTypoLines([], '0.0.0-dev')).toEqual([]);
  });

  test('says the schema, quoted, and the config’s path, then the link to the config’s page under it', () => {
    expect(render(schemaTypoLines(['pubic'], '0.0.0-dev'), 0)).toBe(
      [
        "⚠ 'pubic' is in bfloo/config.yaml but in none of the databases: check its spelling.",
        `  ${CONFIG_DOCS}`,
        ''
      ].join('\n')
    );
  });

  test('says a line for each schema and the link once, under them all', () => {
    const lines = render(schemaTypoLines(['pubic', 'Ap p'], '0.0.0-dev'), 0).split('\n');

    expect(lines).toEqual([
      "⚠ 'pubic' is in bfloo/config.yaml but in none of the databases: check its spelling.",
      "⚠ 'Ap p' is in bfloo/config.yaml but in none of the databases: check its spelling.",
      `  ${CONFIG_DOCS}`,
      ''
    ]);
  });

  test('marks the warning, the name bold inside its quotes, and the path cyan', () => {
    const text = render(schemaTypoLines(['pubic'], '0.0.0-dev'), 16);

    expect(text).toStartWith(
      "\x1b[33m⚠\x1b[39m '\x1b[1mpubic\x1b[22m' is in \x1b[36mbfloo/config.yaml\x1b[39m"
    );
  });

  test('carries a wrapped line on under its words, not under its mark', () => {
    const lines = render(schemaTypoLines(['pubic'], '0.0.0-dev'), 0, 50).split('\n');

    expect(lines.slice(0, 3)).toEqual([
      "⚠ 'pubic' is in bfloo/config.yaml but in none of",
      '  the databases: check its spelling.',
      `  ${CONFIG_DOCS}`
    ]);
  });

  test('points at the page of every config option', () => {
    expect(schemaTypoLines(['pubic'], '0.0.0-dev').at(-1)).toContainEqual({
      link: CONFIG_DOCS,
      href: CONFIG_DOCS
    });
  });
});
