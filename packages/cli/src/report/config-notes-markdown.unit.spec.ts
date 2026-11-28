// `schemaTypoMarkdown` and `imageNotUsedMarkdown`: the comment's lines for a listed schema that no
// database has and for a configured image that a given database made unused, in the terminal's
// words with names in code spans, the comment's marks and one link to the config's page

import { describe, expect, test } from 'bun:test';

import { CONFIG_DOCS } from '../config/constants.ts';
import { imageNotUsedMarkdown, schemaTypoMarkdown } from './config-notes-markdown.ts';
import { COMMENT_WRAP_WIDTH } from './constants.ts';

// The link as the comment writes it
const LINK = `[Every config option](${CONFIG_DOCS})`;

describe('schemaTypoMarkdown', () => {
  test('is no lines when every listed schema is in a database', () => {
    expect(schemaTypoMarkdown([])).toEqual([]);
  });

  test('says the schema in a code span, in quotes, then the link, each a paragraph', () => {
    expect(schemaTypoMarkdown(['pubic'])).toEqual([
      "⚠️ '`pubic`' is in `bfloo/config.yaml` but in none of the databases: check its spelling.",
      '',
      LINK
    ]);
  });

  test('says a line for each schema and the link once, under them all', () => {
    expect(schemaTypoMarkdown(['pubic', 'Ap p'])).toEqual([
      "⚠️ '`pubic`' is in `bfloo/config.yaml` but in none of the databases: check its spelling.",
      '',
      "⚠️ '`Ap p`' is in `bfloo/config.yaml` but in none of the databases: check its spelling.",
      '',
      LINK
    ]);
  });

  test('keeps a name with a backtick whole in a code span that holds it', () => {
    expect(schemaTypoMarkdown(['we`ird'])[0]).toStartWith("⚠️ '``we`ird``' is in ");
  });
});

describe('imageNotUsedMarkdown', () => {
  const note = {
    image: 'supabase/postgres:17.12.0.002',
    databases: ['main'],
    variable: 'BFLOO_REPLAY_DATABASE_URL'
  };

  test('is the note mark, the terminal’s words with names in code spans, and the link', () => {
    const lines = imageNotUsedMarkdown(note);

    expect(lines.join(' ')).toBe(
      'ℹ️ `bfloo/config.yaml` names the image `supabase/postgres:17.12.0.002` for `main`; the run used the database given in `BFLOO_REPLAY_DATABASE_URL`, so the image was not used. ' +
        LINK
    );
  });

  test('wraps at the comment’s width', () => {
    expect(imageNotUsedMarkdown(note).every((line) => line.length <= COMMENT_WRAP_WIDTH)).toBe(
      true
    );
  });

  test('lists several databases as a sentence does', () => {
    expect(imageNotUsedMarkdown({ ...note, databases: ['main', 'app'] }).join(' ')).toContain(
      'for `main` and `app`;'
    );
  });
});
