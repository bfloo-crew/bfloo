// What bfloo-dev says: each message as a person reads it where there is no colour, which marks and
// paths and names are painted in colour, how a path, a size and a time ago are written, and how
// lines are laid out for a stream

import { describe, expect, test } from 'bun:test';

import type { Checked, Problem } from './types.ts';
import {
  agoText,
  buildDoneLine,
  buildingLine,
  cleanedLines,
  helpLines,
  installedLines,
  pathWarningLines,
  problemLines,
  render,
  renderOn,
  sizeText,
  tilded,
  uninstalledLines,
  usedLines,
  whichLines
} from './words.ts';

// The home folder of these messages
const HOME = '/Users/ana';

// Lines as a pipe shows them: no colour, no width limit
const plain = (lines: Parameters<typeof render>[0]) => render(lines, 0, Infinity);

// A folder target on a branch, with changes
const dirtyFolder: Checked = {
  kind: 'folder',
  folder: '/Users/ana/bfloo/repos/bfloo',
  branch: 'chore/dev-cli',
  head: 'b49dc18',
  changed: true
};

// A branch, as the repository has it now
const branch: Checked = {
  kind: 'ref',
  ref: 'feat/gate-deployed-and-environment',
  what: 'branch',
  commit: '024497a1c3e5f7a9b1c3d5e7f9a1b3c5d7e9f1a3'
};

describe('tilded', () => {
  test('writes a path under the home folder with a ~', () => {
    expect(tilded('/Users/ana/.cache/bfloo-dev', HOME)).toBe('~/.cache/bfloo-dev');
  });

  test('writes the home folder itself as a ~', () => {
    expect(tilded(HOME, HOME)).toBe('~');
  });

  test('leaves a path elsewhere, and a folder that only starts like the home folder, alone', () => {
    expect(tilded('/Users/anabel/x', HOME)).toBe('/Users/anabel/x');
  });
});

describe('sizeText', () => {
  test.each([
    { bytes: 0, text: '0 B' },
    { bytes: 999, text: '999 B' },
    { bytes: 1000, text: '1 kB' },
    { bytes: 999_499, text: '999 kB' },
    { bytes: 1_000_000, text: '1 MB' },
    { bytes: 352_400_000, text: '352 MB' }
  ])('writes $bytes bytes as $text', ({ bytes, text }) => {
    expect(sizeText(bytes)).toBe(text);
  });
});

describe('agoText', () => {
  test.each([
    { ms: 0, text: '0 seconds ago' },
    { ms: 1000, text: '1 second ago' },
    { ms: 59_999, text: '59 seconds ago' },
    { ms: 60_000, text: '1 minute ago' },
    { ms: 120_000, text: '2 minutes ago' },
    { ms: 3_600_000, text: '1 hour ago' },
    { ms: 7_200_000, text: '2 hours ago' },
    { ms: 86_400_000, text: '1 day ago' },
    { ms: 3 * 86_400_000, text: '3 days ago' },
    { ms: -5000, text: '0 seconds ago' }
  ])('says $ms milliseconds as $text', ({ ms, text }) => {
    expect(agoText(ms)).toBe(text);
  });
});

describe('installedLines', () => {
  const lines = installedLines(
    {
      shim: '/Users/ana/.local/bin/bfloo-dev',
      origin: 'chore/dev-cli b49dc18',
      repository: '/Users/ana/bfloo/repos/bfloo'
    },
    HOME
  );

  test('says what was installed, where, and what it runs', () => {
    expect(plain(lines)).toBe(
      [
        '✓ bfloo-dev installed: ~/.local/bin/bfloo-dev (its launcher from chore/dev-cli b49dc18)',
        '  It runs bfloo built from ~/bfloo/repos/bfloo, as it is.',
        '  Point it elsewhere with bfloo-dev use <branch or folder>.',
        ''
      ].join('\n')
    );
  });

  test('paints the mark green, the path cyan and the command bold', () => {
    const painted = render(lines, 16, Infinity);

    expect(painted).toContain('\x1b[32m✓\x1b[39m');
    expect(painted).toContain('\x1b[36m~/.local/bin/bfloo-dev\x1b[39m');
    expect(painted).toContain('\x1b[1mbfloo-dev use <branch or folder>\x1b[22m');
  });
});

describe('pathWarningLines', () => {
  test('says the folder is not on the PATH, and the line to add, with $HOME for the home folder', () => {
    expect(plain(pathWarningLines('/Users/ana/.local/bin', HOME))).toBe(
      [
        '⚠ ~/.local/bin is not on your PATH, so your shell does not find bfloo-dev yet.',
        '  Add this to your shell\'s startup file: export PATH="$HOME/.local/bin:$PATH"',
        ''
      ].join('\n')
    );
  });

  test('writes a folder outside the home folder in full', () => {
    expect(plain(pathWarningLines('/opt/tools/bin', HOME))).toContain(
      'export PATH="/opt/tools/bin:$PATH"'
    );
  });
});

describe('uninstalledLines', () => {
  test('says what was removed', () => {
    const done = {
      removed: ['/Users/ana/.local/bin/bfloo-dev', '/Users/ana/.local/share/bfloo-dev/launcher.js'],
      refused: []
    };

    expect(plain(uninstalledLines(done, '/Users/ana/.local/bin', HOME))).toBe(
      [
        '✓ bfloo-dev uninstalled',
        '  removed ~/.local/bin/bfloo-dev',
        '  removed ~/.local/share/bfloo-dev/launcher.js',
        ''
      ].join('\n')
    );
  });

  test('says a file it did not write was left', () => {
    const done = { removed: [], refused: ['/Users/ana/.local/bin/bfloo-dev'] };

    expect(plain(uninstalledLines(done, '/Users/ana/.local/bin', HOME))).toBe(
      '✗ bfloo-dev left ~/.local/bin/bfloo-dev: it did not write it\n'
    );
  });

  test('says there is nothing to remove with the skipped mark', () => {
    const done = { removed: [], refused: [] };

    expect(plain(uninstalledLines(done, '/Users/ana/.local/bin', HOME))).toBe(
      '– bfloo-dev is not installed in ~/.local/bin\n'
    );
  });
});

describe('usedLines', () => {
  test('says a branch, and the commit it is at now', () => {
    expect(plain(usedLines(branch, false, HOME, 7))).toBe(
      '✓ bfloo-dev runs feat/gate-deployed-and-environment (a branch, now at 024497a)\n'
    );
  });

  test('says a tag, and the commit it points at', () => {
    const tag: Checked = { kind: 'ref', ref: 'v1.0.0', what: 'tag', commit: '4d57499aaaaaaaaaaa' };

    expect(plain(usedLines(tag, false, HOME, 7))).toBe(
      '✓ bfloo-dev runs v1.0.0 (a tag, at 4d57499)\n'
    );
  });

  test('says a commit, which pins', () => {
    const commit: Checked = { kind: 'ref', ref: '4d57499', what: 'commit', commit: '4d57499aaaa' };

    expect(plain(usedLines(commit, false, HOME, 7))).toBe('✓ bfloo-dev runs 4d57499 (a commit)\n');
  });

  test('says a ref that is neither, with the commit it names', () => {
    const other: Checked = { kind: 'ref', ref: 'main~2', what: 'ref', commit: '9f8e7d6bbbbb' };

    expect(plain(usedLines(other, false, HOME, 7))).toBe(
      '✓ bfloo-dev runs main~2 (a ref, now at 9f8e7d6)\n'
    );
  });

  test('says a folder, as it is', () => {
    expect(plain(usedLines(dirtyFolder, false, HOME, 7))).toBe(
      '✓ bfloo-dev runs ~/bfloo/repos/bfloo (a folder, as it is)\n'
    );
  });

  test('says the default when use was given no target', () => {
    expect(plain(usedLines(dirtyFolder, true, HOME, 7))).toBe(
      '✓ bfloo-dev runs ~/bfloo/repos/bfloo (a folder, as it is), its default\n'
    );
  });
});

describe('whichLines', () => {
  const facts = { home: HOME, now: 1_000_000_000_000, shortCommit: 7 };

  test('says a folder on a branch with changes, its build and how old it is', () => {
    const lines = whichLines(
      dirtyFolder,
      {
        key: '3f2a1c9e7b0d4a11',
        binary: '/Users/ana/.cache/bfloo-dev/builds/3f2a1c9e7b0d4a11/bfloo',
        built: 1_000_000_000_000 - 120_000
      },
      facts
    );

    expect(plain(lines)).toBe(
      [
        'bfloo-dev runs ~/bfloo/repos/bfloo (a folder, on chore/dev-cli, with uncommitted changes), at b49dc18',
        '  build 3f2a1c9e: ~/.cache/bfloo-dev/builds/3f2a1c9e7b0d4a11/bfloo, built 2 minutes ago',
        ''
      ].join('\n')
    );
  });

  test('says a clean folder with a detached head, and a build not made yet', () => {
    const detached: Checked = {
      kind: 'folder',
      folder: '/Users/ana/x',
      head: 'abc1234',
      changed: false
    };

    expect(plain(whichLines(detached, { key: '00112233445566aa' }, facts))).toBe(
      [
        'bfloo-dev runs ~/x (a folder, on a detached head), at abc1234',
        '  build 00112233: not built yet',
        ''
      ].join('\n')
    );
  });

  test('says a branch and the commit it is at', () => {
    expect(plain(whichLines(branch, { key: 'ffeeddccbbaa9988' }, facts))).toBe(
      [
        'bfloo-dev runs feat/gate-deployed-and-environment (a branch), at 024497a',
        '  build ffeeddcc: not built yet',
        ''
      ].join('\n')
    );
  });
});

describe('cleanedLines', () => {
  test('says how many builds and how much were removed, and from where', () => {
    expect(
      plain(cleanedLines({ builds: 4, bytes: 352_400_000 }, '/Users/ana/.cache/bfloo-dev', HOME))
    ).toBe('✓ bfloo-dev removed 4 builds (352 MB) from ~/.cache/bfloo-dev\n');
  });

  test('says one build in the singular', () => {
    expect(plain(cleanedLines({ builds: 1, bytes: 88_000_000 }, '/c', HOME))).toBe(
      '✓ bfloo-dev removed 1 build (88 MB) from /c\n'
    );
  });
});

describe('buildingLine and buildDoneLine', () => {
  test('say a folder is being built, and its uncommitted changes', () => {
    expect(plain([buildingLine(dirtyFolder, HOME, 7), buildDoneLine(1100)])).toBe(
      '• bfloo-dev: building ~/bfloo/repos/bfloo (with uncommitted changes)…\n  1.1s\n'
    );
  });

  test('say a clean folder without a remark', () => {
    const clean: Checked = { ...dirtyFolder, changed: false };

    expect(plain([buildingLine(clean, HOME, 7)])).toBe(
      '• bfloo-dev: building ~/bfloo/repos/bfloo…\n'
    );
  });

  test('say a branch with its commit', () => {
    const main: Checked = { kind: 'ref', ref: 'main', what: 'branch', commit: '4d57499aaaa' };

    expect(plain([buildingLine(main, HOME, 7)])).toBe('• bfloo-dev: building main 4d57499…\n');
  });

  test('name a commit once', () => {
    const commit: Checked = { kind: 'ref', ref: '9f8e7d6', what: 'commit', commit: '9f8e7d6bbbb' };

    expect(plain([buildingLine(commit, HOME, 7)])).toBe('• bfloo-dev: building 9f8e7d6…\n');
  });

  test('end the line with the time, on the same line when put together', () => {
    expect(
      render([[...buildingLine(dirtyFolder, HOME, 7), ...buildDoneLine(1100)]], 0, Infinity)
    ).toBe('• bfloo-dev: building ~/bfloo/repos/bfloo (with uncommitted changes)…  1.1s\n');
  });
});

describe('problemLines', () => {
  test('says a sentence and what to do about it', () => {
    const problem: Problem = { kind: 'said', message: 'something broke', note: 'Try again.' };

    expect(plain(problemLines(problem, HOME))).toBe('✗ bfloo-dev: something broke\n  Try again.\n');
  });

  test('says a sentence alone', () => {
    expect(plain(problemLines({ kind: 'said', message: 'something broke' }, HOME))).toBe(
      '✗ bfloo-dev: something broke\n'
    );
  });

  test('says a ref that is neither a branch nor a commit, and that it never fetches', () => {
    const problem: Problem = {
      kind: 'unknown-ref',
      ref: 'feat/new',
      repository: '/Users/ana/bfloo/repos/bfloo'
    };

    expect(plain(problemLines(problem, HOME))).toBe(
      [
        "✗ bfloo-dev: 'feat/new' is neither a branch nor a commit of ~/bfloo/repos/bfloo",
        '  bfloo-dev never fetches: a branch only on GitHub needs git fetch, then origin/feat/new.',
        ''
      ].join('\n')
    );
  });

  test('says a folder that is not a checkout, as it was typed, and what a folder target is', () => {
    expect(plain(problemLines({ kind: 'not-a-checkout', typed: './notes' }, HOME))).toBe(
      [
        '✗ bfloo-dev: ./notes is not a checkout of this repository',
        '  A folder target is the root of a checkout: the folder that holds package.json and packages/.',
        ''
      ].join('\n')
    );
  });

  test('says a kept folder is gone, and how to choose again', () => {
    expect(plain(problemLines({ kind: 'gone', folder: '/Users/ana/old' }, HOME))).toBe(
      [
        '✗ bfloo-dev: ~/old, which it runs, no longer exists',
        '  Choose another with bfloo-dev use <branch or folder>, or go back to its default with bfloo-dev use.',
        ''
      ].join('\n')
    );
  });

  test('says a build failed, with the last lines of its output behind an edge', () => {
    const problem: Problem = {
      kind: 'build',
      label: 'feat/broken 1a2b3c4',
      output: ['error: Could not resolve "./missing.ts"']
    };

    expect(plain(problemLines(problem, HOME))).toBe(
      [
        '✗ bfloo-dev: the build of feat/broken 1a2b3c4 failed',
        '  │ error: Could not resolve "./missing.ts"',
        ''
      ].join('\n')
    );
  });

  test('says an install failed, with its output', () => {
    const problem: Problem = {
      kind: 'install',
      label: 'old-commit 9f8e7d6',
      output: ['error: offline', 'error: left-pad not in the cache']
    };

    expect(plain(problemLines(problem, HOME))).toBe(
      [
        '✗ bfloo-dev: bun install failed for old-commit 9f8e7d6',
        '  │ error: offline',
        '  │ error: left-pad not in the cache',
        ''
      ].join('\n')
    );
  });

  test('says a lockfile is out of date, and that nothing was installed loosely', () => {
    const problem: Problem = {
      kind: 'lockfile',
      label: 'main 4d57499',
      output: ['lockfile had changes']
    };

    expect(plain(problemLines(problem, HOME))).toBe(
      [
        '✗ bfloo-dev: bun.lock is out of date for main 4d57499',
        '  bfloo-dev installs exactly what bun.lock says, never more.',
        '  │ lockfile had changes',
        ''
      ].join('\n')
    );
  });

  test('says a git failure, with what git said', () => {
    const problem: Problem = {
      kind: 'git',
      where: '/Users/ana/x',
      output: ['fatal: not a git repository']
    };

    expect(plain(problemLines(problem, HOME))).toBe(
      ['✗ bfloo-dev: git failed in ~/x', '  │ fatal: not a git repository', ''].join('\n')
    );
  });

  test('shows the last ten lines of an output and counts the earlier ones', () => {
    const output = [
      'one',
      'two',
      'three',
      'four',
      'five',
      'six',
      'seven',
      'eight',
      'nine',
      'ten',
      'eleven',
      'twelve'
    ];
    const problem: Problem = { kind: 'build', label: 'x', output };

    expect(plain(problemLines(problem, HOME))).toBe(
      [
        '✗ bfloo-dev: the build of x failed',
        '  │ … 2 earlier lines',
        '  │ three',
        '  │ four',
        '  │ five',
        '  │ six',
        '  │ seven',
        '  │ eight',
        '  │ nine',
        '  │ ten',
        '  │ eleven',
        '  │ twelve',
        ''
      ].join('\n')
    );
  });

  test('counts one earlier line in the singular', () => {
    const output = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];

    expect(plain(problemLines({ kind: 'build', label: 'x', output }, HOME))).toContain(
      '  │ … 1 earlier line\n'
    );
  });

  test('takes the escape sequences out of a program’s output', () => {
    const problem: Problem = { kind: 'build', label: 'x', output: ['\x1b[31mred\x1b[39m'] };

    expect(plain(problemLines(problem, HOME))).toContain('  │ red\n');
  });

  test('paints the mark red and the sentence bold', () => {
    const painted = render(problemLines({ kind: 'said', message: 'broke' }, HOME), 16, Infinity);

    expect(painted).toContain('\x1b[31m✗\x1b[39m');
    expect(painted).toContain('\x1b[1mbfloo-dev: broke\x1b[22m');
  });
});

describe('helpLines', () => {
  test('lists each call and says where the launcher came from', () => {
    expect(plain(helpLines('chore/dev-cli b49dc18'))).toBe(
      [
        'bfloo-dev runs the Bfloo CLI of a branch or a folder of one repository, as bfloo does.',
        '',
        '  bfloo-dev <bfloo arguments>',
        '      Runs bfloo with them, built from what bfloo-dev runs; rebuilt only when that code changed.',
        '  bfloo-dev --at <target> <bfloo arguments>',
        '      The same, once; what bfloo-dev runs stays as it was. Only as the first argument.',
        '  bfloo-dev use [<branch or folder>]',
        '      Points bfloo-dev at a branch, a tag, a commit or a folder (a path); alone, back at its default: the repository it was installed from, as it is.',
        '  bfloo-dev which',
        '      Says what bfloo-dev runs, and its build. It builds nothing.',
        '  bfloo-dev clean',
        '      Empties the cache of builds.',
        '  bfloo-dev --dev-help',
        "      This help. Every other argument, --help included, is bfloo's.",
        '',
        'Its launcher came from chore/dev-cli b49dc18.',
        ''
      ].join('\n')
    );
  });
});

describe('render and renderOn', () => {
  test('wrap a line to the width, its continuation under its text', () => {
    const lines = [['✓', ' ', { layout: 'hang' } as const, 'one two three four five'] as const];

    expect(render(lines, 0, 12)).toBe('✓ one two\n  three four\n  five\n');
  });

  test('give a pipe plain text with no limit', () => {
    expect(
      renderOn(
        installedLines({ shim: '/s', origin: 'o', repository: '/r' }, HOME),
        { isTTY: false },
        {}
      )
    ).toBe(plain(installedLines({ shim: '/s', origin: 'o', repository: '/r' }, HOME)));
  });

  test('give a terminal colour', () => {
    expect(
      renderOn(
        problemLines({ kind: 'said', message: 'x' }, HOME),
        { isTTY: true, columns: 80 },
        { TERM: 'xterm' }
      )
    ).toContain('\x1b[31m');
  });

  test('keep a terminal plain when NO_COLOR is set', () => {
    expect(
      renderOn(
        problemLines({ kind: 'said', message: 'x' }, HOME),
        { isTTY: true, columns: 80 },
        { TERM: 'xterm', NO_COLOR: '1' }
      )
    ).toBe('✗ bfloo-dev: x\n');
  });
});
