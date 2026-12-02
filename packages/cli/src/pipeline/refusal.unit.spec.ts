// `refusal`: each problem drawn as an error on stderr (the summary after the command's name, the
// fields, the end of a tool's output, one `Next:`) and as a `--json` message in one string, with
// exit code 4, and what the problems of both commands share

import { describe, expect, test } from 'bun:test';

import { asCommand, asName, asPath, asVariable, say } from '@bfloo/words';

import { render } from '../output/terminal.ts';
import { refusal, refused } from './refusal.ts';
import type { RunProblem } from './types.ts';

// A failed command's problem, as the replay says one
const FAILED: RunProblem = {
  what: say`the migrate command failed at the base commit`,
  fields: [
    { label: 'command', value: [asCommand('bun run scripts/nope.ts')] },
    { label: 'commit', value: ['ea37cc3 (main)'] },
    { label: 'ended', value: ['exit code 1'] }
  ],
  output: {
    heading: 'The end of its output',
    lines: ['one', 'two', 'error: Module not found "scripts/nope.ts"'],
    keep: 2
  },
  next: say`run the command in a clean checkout of ${asName('main')} to see why.`
};

// A problem of one sentence and a next step, as most are
const SIMPLE: RunProblem = {
  what: say`this folder is in no git repository`,
  fields: [{ label: 'folder', value: [asPath('.')] }],
  next: say`run it inside the repository of the migrations.`
};

describe('refusal as text', () => {
  test('draws the designed layout: summary, fields, the end of the output, one next step', () => {
    const outcome = refusal('replay_failed', [FAILED], 'text', 'review');

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stdout).toEqual([]);
    expect(render(outcome.stderr, 0)).toBe(
      [
        '✗ bfloo review could not be made: the migrate command failed at the base commit',
        '',
        '  command   bun run scripts/nope.ts',
        '  commit    ea37cc3 (main)',
        '  ended     exit code 1',
        '',
        '  The end of its output',
        '  │ ... 1 earlier line',
        '  │ two',
        '  │ error: Module not found "scripts/nope.ts"',
        '',
        '  Next: run the command in a clean checkout of main to see why.',
        ''
      ].join('\n')
    );
  });

  test('names the command in the summary: `bfloo gate` for the gate', () => {
    const outcome = refusal('no_repository', [SIMPLE], 'text', 'gate');

    expect(render(outcome.stderr, 0)).toStartWith(
      '✗ bfloo gate could not be made: this folder is in no git repository\n'
    );
  });

  test('leaves out what a problem has none of: no fields, no output', () => {
    const outcome = refusal(
      'no_repository',
      [{ what: say`git could not be run`, next: say`install git.` }],
      'text',
      'review'
    );

    expect(render(outcome.stderr, 0)).toBe(
      '✗ bfloo review could not be made: git could not be run\n\n  Next: install git.\n'
    );
  });

  test('keeps the marks of the words, so a terminal shows a name bold and a command whole', () => {
    const outcome = refusal('no_repository', [SIMPLE], 'text', 'review');

    expect(outcome.stderr.flat()).toContainEqual({ text: '.', style: 'path' });
  });

  test('says a problem that stands on its own after `bfloo review `, not as one not made', () => {
    const outcome = refusal(
      'write_failed',
      [
        {
          what: say`could not write ${asPath('out.json')}`,
          standalone: true,
          fields: [{ label: 'why', value: ['permission denied'] }],
          next: say`check the folder.`
        }
      ],
      'text',
      'review'
    );

    expect(outcome.exitCode).toBe(4);
    expect(render(outcome.stderr, 0)).toStartWith('✗ bfloo review could not write out.json\n');
  });

  test('starts with no blank line when the error is the first thing on stderr', () => {
    const outcome = refusal('no_repository', [SIMPLE], 'text', 'review');

    expect(outcome.stderr[0]).not.toEqual([]);
    expect(render(outcome.stderr, 0)).toStartWith('✗ ');
  });

  test('starts with a blank line when a checklist was shown above it', () => {
    const outcome = refusal('replay_failed', [FAILED], 'text', 'gate', true);

    expect(outcome.stderr[0]).toEqual([]);
    expect(render(outcome.stderr, 0)).toStartWith('\n✗ bfloo gate could not be made: ');
    expect(outcome.stderr).toEqual([
      [],
      ...refusal('replay_failed', [FAILED], 'text', 'gate').stderr
    ]);
  });

  test('draws several problems apart by a blank line, each with its own next step', () => {
    const outcome = refusal('write_failed', [SIMPLE, SIMPLE], 'text', 'review');
    const text = render(outcome.stderr, 0);

    expect(text.match(/✗ bfloo review/g)).toHaveLength(2);
    expect(text.match(/Next:/g)).toHaveLength(2);
    expect(text).toContain('\n\n✗ bfloo review');
  });
});

describe('refusal as JSON', () => {
  test('keeps the shape: problems of a kind and a message, exit code 4, nothing on stderr', () => {
    const outcome = refusal('no_repository', [SIMPLE], 'json', 'review');

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stderr).toEqual([]);
    expect(render(outcome.stdout, 0)).toBe(
      `${JSON.stringify({
        problems: [
          {
            kind: 'no_repository',
            message:
              'bfloo review could not be made: this folder is in no git repository. folder: .' +
              ' Run it inside the repository of the migrations.'
          }
        ]
      })}\n`
    );
  });

  test('writes the summary, each field, the heading and last lines of the output, then the next step', () => {
    const outcome = refusal('replay_failed', [FAILED], 'json', 'gate');

    expect(render(outcome.stdout, 0)).toBe(
      `${JSON.stringify({
        problems: [
          {
            kind: 'replay_failed',
            message:
              'bfloo gate could not be made: the migrate command failed at the base commit.' +
              ' command: bun run scripts/nope.ts. commit: ea37cc3 (main). ended: exit code 1.\n' +
              'The end of its output:\ntwo\nerror: Module not found "scripts/nope.ts"\n' +
              'Run the command in a clean checkout of main to see why.'
          }
        ]
      })}\n`
    );
  });

  test('keeps a next step that starts with a command as typed, not capitalised', () => {
    const outcome = refusal(
      'target_failed',
      [
        {
          what: say`production could not be reached`,
          next: say`${asCommand('bfloo ping')} checks it.`
        }
      ],
      'json',
      'gate'
    );

    expect(render(outcome.stdout, 0)).toContain('bfloo ping checks it.');
  });

  test('says each problem apart with its kind, and a problem that stands on its own as it is', () => {
    const outcome = refusal(
      'write_failed',
      [
        { what: say`could not write ${asPath('a')}`, standalone: true, next: say`retry.` },
        { what: say`could not write ${asPath('b')}`, standalone: true, next: say`retry.` }
      ],
      'json',
      'review'
    );

    expect(render(outcome.stdout, 0)).toBe(
      `${JSON.stringify({
        problems: [
          { kind: 'write_failed', message: 'bfloo review could not write a. Retry.' },
          { kind: 'write_failed', message: 'bfloo review could not write b. Retry.' }
        ]
      })}\n`
    );
  });

  test('ends a field that carries its own stop or question mark with it, not with two', () => {
    const outcome = refusal(
      'target_failed',
      [
        {
          what: say`production could not be reached`,
          fields: [{ label: 'why', value: ['is PostgreSQL running there?'] }],
          next: say`retry.`
        }
      ],
      'json',
      'gate'
    );

    expect(render(outcome.stdout, 0)).toContain('why: is PostgreSQL running there? Retry.');
  });

  test('is the same after a checklist: the blank line is for a person’s stderr alone', () => {
    const plainJson = refusal('replay_failed', [FAILED], 'json', 'review');
    const afterChecklist = refusal('replay_failed', [FAILED], 'json', 'review', true);

    expect(afterChecklist).toEqual(plainJson);
  });

  test('takes a tool’s escape sequences out of the output, in the message and in the text', () => {
    const coloured = {
      ...FAILED,
      output: {
        heading: 'The end of its output',
        lines: ['\x1b[0m\x1b[31mmigration 003_broken.sql failed\x1b[0m', '\x1b]0;owned\x07done'],
        keep: 5
      }
    };

    const json = render(refusal('replay_failed', [coloured], 'json', 'review').stdout, 0);
    const text = render(refusal('replay_failed', [coloured], 'text', 'review').stderr, 0);

    expect(json).toContain('migration 003_broken.sql failed\\ndone\\n');
    expect(json).not.toContain('\\u001b');
    expect(json.includes('\x1b')).toBe(false);
    expect(text).toContain('│ migration 003_broken.sql failed\n');
    expect(text).not.toContain('u001b');
  });

  test('leaves no escape in the message when taking one sequence out would join another', () => {
    const joined = {
      ...FAILED,
      output: {
        heading: 'The end of its output',
        lines: ['\x1b\x1b[0m[31mhi'],
        keep: 5
      }
    };

    const json = render(refusal('replay_failed', [joined], 'json', 'review').stdout, 0);

    expect(json).toContain('hi');
    expect(json).not.toContain('\\u001b');
    expect(json.includes('\x1b')).toBe(false);
  });

  test('writes no output lines when none are kept, as the text shows none', () => {
    const none = {
      ...FAILED,
      output: { heading: 'The end of its output', lines: ['a', 'b'], keep: 0 }
    };

    const json = render(refusal('replay_failed', [none], 'json', 'review').stdout, 0);
    const text = render(refusal('replay_failed', [none], 'text', 'review').stderr, 0);

    expect(json).toContain('The end of its output:\\n\\nRun the command');
    expect(json).not.toContain('a\\nb');
    expect(text).not.toContain('│ a');
    expect(text).not.toContain('│ b');
  });

  test('says a fix as `Fix:` and its lines, in the text and in the message', () => {
    const fixed = { ...SIMPLE, fix: ['allow_unverified_tls: true'] };

    const json = render(refusal('target_failed', [fixed], 'json', 'gate').stdout, 0);
    const text = render(refusal('target_failed', [fixed], 'text', 'gate').stderr, 0);

    expect(json).toContain('\\nFix:\\nallow_unverified_tls: true\\nRun it inside');
    expect(text).toContain('  Fix:\n  │ allow_unverified_tls: true\n\n  Next: run it inside');
  });

  test('leaves out the output of a tool that printed nothing', () => {
    const outcome = refusal(
      'replay_failed',
      [{ ...FAILED, output: { heading: 'The end of its output', lines: [], keep: 20 } }],
      'json',
      'review'
    );

    expect(render(outcome.stdout, 0)).not.toContain('The end of its output');
  });

  test('keeps a variable’s name and no address of the throwaway in any message', () => {
    const outcome = refusal(
      'no_database',
      [
        {
          what: say`the throwaway database is the target`,
          fields: [{ label: 'variable', value: [asVariable('BFLOO_REPLAY_DATABASE_URL')] }],
          next: say`set it.`
        }
      ],
      'json',
      'gate'
    );

    expect(render(outcome.stdout, 0)).toContain('variable: BFLOO_REPLAY_DATABASE_URL.');
  });
});

// A problem that ends with a page that tells more (as of 2026-11-23)
const WITH_PAGE: RunProblem = {
  ...SIMPLE,
  see: { see: 'See what it must do:', url: 'https://example.test/page.md' }
};

describe('refusal, a problem with a page that tells more', () => {
  test('draws the page on the line under the next step, at its indent, no blank line between', () => {
    const outcome = refusal('replay_failed', [WITH_PAGE], 'text', 'review');

    expect(render(outcome.stderr, 0)).toBe(
      [
        '✗ bfloo review could not be made: this folder is in no git repository',
        '',
        '  folder   .',
        '',
        '  Next: run it inside the repository of the migrations.',
        '  See what it must do: https://example.test/page.md',
        ''
      ].join('\n')
    );
  });

  test('says it in a --json message after the next step', () => {
    const outcome = refusal('replay_failed', [WITH_PAGE], 'json', 'review');

    expect(render(outcome.stdout, 0)).toContain(
      'Run it inside the repository of the migrations. See what it must do: https://example.test/page.md'
    );
  });

  test('draws nothing more for a problem without one', () => {
    const outcome = refusal('replay_failed', [SIMPLE], 'text', 'review');

    expect(render(outcome.stderr, 0)).not.toContain('See');
  });
});

describe('refused', () => {
  // A file that could not be written, as `writeOutput` says one
  const UNWRITTEN: RunProblem = {
    what: say`could not write ${asPath('comment.md')}`,
    standalone: true,
    fields: [{ label: 'why', value: ['nothing is at that path'] }],
    next: say`check that the folder exists.`
  };

  test('ends as `refusal` ends, and keeps the problem as it was given', () => {
    const run = refused('replay_failed', FAILED, 'text', 'review', true);

    expect(run.problem).toBe(FAILED);
    expect(run.outcome).toEqual(refusal('replay_failed', [FAILED], 'text', 'review', true));
  });

  test('says the files that could not be written after the problem, a blank line between', () => {
    const outcome = refused('replay_failed', FAILED, 'text', 'review').withUnwritten([UNWRITTEN]);
    const text = render(outcome.stderr, 0);

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stdout).toEqual([]);
    expect(text).toStartWith('✗ bfloo review could not be made: the migrate command failed');
    expect(text).toContain('\n\n✗ bfloo review could not write comment.md\n');
  });

  test('says them as write_failed problems after the problem with --json', () => {
    const outcome = refused('replay_failed', FAILED, 'json', 'review').withUnwritten([UNWRITTEN]);
    const document: unknown = JSON.parse(render(outcome.stdout, 0));

    expect(outcome.stderr).toEqual([]);
    expect(document).toEqual({
      problems: [
        expect.objectContaining({ kind: 'replay_failed' }),
        {
          kind: 'write_failed',
          message:
            'bfloo review could not write comment.md. why: nothing is at that path. Check that the folder exists.'
        }
      ]
    });
  });

  test('says no more than the problem when every file was written', () => {
    expect(refused('replay_failed', FAILED, 'text', 'review').withUnwritten([])).toEqual(
      refusal('replay_failed', [FAILED], 'text', 'review')
    );
  });
});
