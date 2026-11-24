// `unknownTarget`: an environment or a database the config doesn't have, as an error with the name
// it likely meant or else the names there are as a field, and as a `--json` problem, exit code 2

import { describe, expect, test } from 'bun:test';

import { asName, asPath, asTyped, say } from '@bfloo/words';

import { render } from '../output/terminal.ts';
import type { UnknownTarget } from '../project/targets.ts';
import { unknownTarget } from './unknown-target.ts';

// The config's path, as every refusal names it
const CONFIG_PATH = asPath('bfloo/config.yaml');

// An environment refused with the one it likely meant
const MEANT: UnknownTarget = {
  kind: 'unknown_environment',
  problem: say`${CONFIG_PATH} has no environment ${asTyped(asName('prod'))}. Did you mean ${asName('production')}?`
};

// An environment refused, with every one there is
const LISTED: UnknownTarget = {
  kind: 'unknown_environment',
  problem: say`${CONFIG_PATH} has no environment ${asTyped(asName('qa'))}`,
  known: {
    label: 'environments',
    names: say`${asName('local')}, ${asName('staging')} and ${asName('production')}`
  }
};

// A database refused in an environment, with every one it lists
const DATABASE: UnknownTarget = {
  kind: 'unknown_database',
  problem: say`${CONFIG_PATH} has no database ${asTyped(asName('billing'))} in ${asName('production')}`,
  known: { label: 'databases', names: say`${asName('main')}` }
};

describe('unknownTarget', () => {
  test('says the name it likely meant in the summary, and where the environments are listed', () => {
    const outcome = unknownTarget(MEANT, 'text');

    expect({ ...outcome, stderr: render(outcome.stderr, 0) }).toEqual({
      exitCode: 2,
      stdout: [],
      stderr: [
        "✗ bfloo/config.yaml has no environment 'prod'. Did you mean production?",
        '',
        '  Next: bfloo env lists every environment and what it reads.',
        ''
      ].join('\n')
    });
  });

  test('lists every name there is as a field when none is near', () => {
    expect(render(unknownTarget(LISTED, 'text').stderr, 0)).toBe(
      [
        "✗ bfloo/config.yaml has no environment 'qa'",
        '',
        '  environments   local, staging and production',
        '',
        '  Next: bfloo env lists every environment and what it reads.',
        ''
      ].join('\n')
    );
  });

  test('says where the databases are listed for a database', () => {
    expect(render(unknownTarget(DATABASE, 'text').stderr, 0)).toBe(
      [
        "✗ bfloo/config.yaml has no database 'billing' in production",
        '',
        '  databases   main',
        '',
        '  Next: bfloo env lists every database and what it reads.',
        ''
      ].join('\n')
    );
  });

  test('marks each name as a name, bold and whole, and the config as a path', () => {
    const [first] = unknownTarget(MEANT, 'text').stderr;

    expect(first).toContainEqual({ text: 'prod', style: 'name' });
    expect(first).toContainEqual({ text: 'production', style: 'name' });
    expect(first).toContainEqual({ text: 'bfloo/config.yaml', style: 'path' });
  });

  test.each([
    {
      case: 'a name meant',
      unknown: MEANT,
      message: "bfloo/config.yaml has no environment 'prod'. Did you mean production?"
    },
    {
      case: 'the names there are',
      unknown: LISTED,
      message:
        "bfloo/config.yaml has no environment 'qa'. The environments are local, staging and production."
    }
  ])('says $case as a sentence in a --json problem, with its kind', ({ unknown, message }) => {
    const outcome = unknownTarget(unknown, 'json');

    expect(outcome.exitCode).toBe(2);
    expect(outcome.stderr).toEqual([]);
    expect(render(outcome.stdout, 0)).toBe(
      `${JSON.stringify({ problems: [{ kind: 'unknown_environment', message }] })}\n`
    );
  });
});
