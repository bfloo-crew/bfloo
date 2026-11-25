// `configProblemsLine` and `gateMajorNoteLine`: the warning of a config a review passed over and the
// note of a key a gate did not follow, each a line of its own mark, its words and the link to every
// config option

import { describe, expect, test } from 'bun:test';

import { CONFIG_DOCS } from '../config/constants.ts';
import { render } from '../output/terminal.ts';
import { configProblemsLine, gateMajorNoteLine } from './config-notes.ts';

// What a gate's note is told of: the config says 17 for `main`, and `production` runs 16
const NOTE = { configured: 17, running: 16, database: 'main', environment: 'production' };

describe('configProblemsLine', () => {
  test('is the warning mark, the sentence and the link to every config option', () => {
    expect(render([configProblemsLine()], 0)).toBe(
      `⚠ bfloo/config.yaml has problems, so it was not read: run bfloo to see them. ${CONFIG_DOCS}\n`
    );
  });

  test('draws the mark as a warning and the file as a path, in colour', () => {
    const line = render([configProblemsLine()], 16);

    expect(line).toStartWith('\x1b[33m⚠\x1b[39m ');
    expect(line).toContain('\x1b[36mbfloo/config.yaml\x1b[39m');
  });

  test('points at the page of every config option', () => {
    expect(configProblemsLine()).toContainEqual({ link: CONFIG_DOCS, href: CONFIG_DOCS });
  });
});

describe('gateMajorNoteLine', () => {
  test('is the note mark, what the config says and the target runs, and the link', () => {
    expect(render([gateMajorNoteLine(NOTE)], 0)).toBe(
      `• bfloo/config.yaml says PostgreSQL 17 for main; production runs 16, which the gate replayed on. ${CONFIG_DOCS}\n`
    );
  });

  test('names the database and the environment it was given', () => {
    expect(
      render([gateMajorNoteLine({ ...NOTE, database: 'analytics', environment: 'staging' })], 0)
    ).toContain('for analytics; staging runs 16');
  });

  test('points at the page of every config option', () => {
    expect(gateMajorNoteLine(NOTE)).toContainEqual({ link: CONFIG_DOCS, href: CONFIG_DOCS });
  });
});
