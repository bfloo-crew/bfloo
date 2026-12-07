// The install page's hand-check commands, read from its code blocks and run exactly as written
// against a made-up release (archives and a SHA256SUMS in a temporary folder): the check passes for
// the file the release lists and fails for a damaged one, so the page cannot drift from what works.
// The page's install commands, download addresses, archive names and glibc floor are held to the
// release's address and table, and its Homebrew commands to the tap and formula the release writes.

import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { FORMULA_NAME, TAP_NAME } from './homebrew-formula.ts';
import { RELEASE_TARGETS } from './release-targets.ts';
import { ROOT } from './test/checks.ts';

// The page under test
const PAGE = readFileSync(join(ROOT, 'manual', 'cli', 'install.md'), 'utf8');

// Every line of the page's `bash` code blocks, in order
const BASH_LINES = [...PAGE.matchAll(/^```bash\n([\s\S]*?)^```/gm)].flatMap((block) =>
  (block[1] ?? '').split('\n').filter((line) => line !== '')
);

// The page's hand-check commands: a line that picks an archive's line out of SHA256SUMS and checks
// it, with the tool it checks with and the archive it names
const CHECKS = BASH_LINES.filter((line) => /^grep ' bfloo-\S+\$' SHA256SUMS \| /.test(line)).map(
  (command) => ({
    command,
    tool: /\| (shasum|sha256sum) /.exec(command)?.[1] ?? '',
    asset: /^grep ' (\S+)\$'/.exec(command)?.[1] ?? ''
  })
);

// The glibc floor of each Linux platform of the release table
const FLOORS = RELEASE_TARGETS.flatMap(({ glibcFloor }) =>
  glibcFloor === undefined ? [] : [{ floor: glibcFloor }]
);

// The tag and file of each `curl -fsSLO` line of the page's by-hand steps
const FETCHES = BASH_LINES.flatMap((line) => {
  const found =
    /^curl -fsSLO https:\/\/github\.com\/bfloo-crew\/bfloo\/releases\/download\/(v\d+\.\d+\.\d+)\/(\S+)$/.exec(
      line
    );
  return found ? [{ tag: found[1], file: found[2] }] : [];
});

// The two tags of the page's pinned command: the one in the script's address, then the one named
// by `--version`
const PINS = BASH_LINES.flatMap(
  (line) =>
    /^curl -fsSL https:\/\/github\.com\/bfloo-crew\/bfloo\/releases\/download\/(v\S+)\/install\.sh \| sh -s -- --version (v\S+)$/
      .exec(line)
      ?.slice(1) ?? []
);

// Every `brew` command of the page, in a code block (indented in a list too) or a code span
const BREW_COMMANDS = [...PAGE.matchAll(/(?:^ *|`)(brew [^`\n]+)/gm)].map(
  (found) => found[1] ?? ''
);

// The formula's full name, which every `brew` command but the tap's own names
const FORMULA = `${TAP_NAME}/${FORMULA_NAME}`;

// Whether a `brew` command ends with what it should name, in any case: the tap when it adds or
// removes it, the formula otherwise
function namesBfloo(command: string): boolean {
  const target = command.toLowerCase().split(' ').at(-1);
  return /^brew (?:un)?tap /.test(command) ? target === TAP_NAME : target === FORMULA;
}

// The release table's archives, which the page's by-hand download names the first of
const ASSETS = RELEASE_TARGETS.map((target) => target.asset);

// The checks whose tool this machine has, which are the ones it can run (the others have no case)
const RUNNABLE = CHECKS.filter(({ tool }) => Bun.which(tool) !== null);

// The sha256 of some bytes, as `SHA256SUMS` writes it
const sha256 = (bytes: string) => createHash('sha256').update(bytes).digest('hex');

// What a made-up release's archive holds, by asset
const archiveBytes = (asset: string) => `the archive ${asset}\n`;

// A folder laid out as the release's page is: every platform's archive and a SHA256SUMS over them,
// two spaces between a sha256 and a name as `sha256sum` writes it
function madeUpRelease(): string {
  const folder = tempFolder();
  for (const { asset } of RELEASE_TARGETS) writeFileSync(join(folder, asset), archiveBytes(asset));
  const sums = RELEASE_TARGETS.map(
    ({ asset }) => `${sha256(archiveBytes(asset))}  ${asset}\n`
  ).join('');
  writeFileSync(join(folder, 'SHA256SUMS'), sums);
  return folder;
}

// Runs a command of the page as written, in a folder, under `sh`
function runCommand(command: string, folder: string) {
  return runProcess(['sh', '-c', command], { cwd: folder });
}

describe('the install page', () => {
  test('gives a check with shasum for macOS, then one with sha256sum for Linux', () => {
    expect(CHECKS.map(({ tool, asset }) => ({ tool, os: asset.split('-')[1] }))).toEqual([
      { tool: 'shasum', os: 'darwin' },
      { tool: 'sha256sum', os: 'linux' }
    ]);
  });

  test('checks archives of the release table, and this machine can run one of the checks', () => {
    const assets = RELEASE_TARGETS.map((target) => target.asset);

    expect(CHECKS.every(({ asset }) => assets.includes(asset))).toBe(true);
    // Without a runnable check the cases below would register nothing and pass
    expect(RUNNABLE.length).toBeGreaterThan(0);
  });

  test.each(FLOORS)('says the glibc floor $floor of the release table', ({ floor }) => {
    expect(PAGE).toContain(`glibc ${floor} or newer`);
  });

  test('downloads the archive, then SHA256SUMS, from the release of one tag', () => {
    expect(FETCHES.map(({ file }) => file)).toEqual([ASSETS[0], 'SHA256SUMS']);
    expect(FETCHES[0]?.tag).toBe(FETCHES[1]?.tag);
  });

  test('pins the install script and the binary to one tag', () => {
    expect(PINS).toHaveLength(2);
    expect(PINS[0]).toBe(PINS[1]);
  });

  test.each(RELEASE_TARGETS)('names the archive of $platform', ({ asset }) => {
    expect(PAGE).toContain(asset);
  });

  test('installs from the newest release at the address the release workflow publishes', () => {
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');

    // The workflow puts install.sh in the release, so this address serves it
    expect(workflow).toContain('cp install.sh release/install.sh');
    expect(BASH_LINES).toContain(
      'curl -fsSL https://github.com/bfloo-crew/bfloo/releases/latest/download/install.sh | sh'
    );
  });

  describe.each(RUNNABLE)('its $tool check', ({ command, asset }) => {
    test('passes for the archive the release lists', async () => {
      const folder = madeUpRelease();

      const run = await runCommand(command, folder);

      expect(run).toEqual({ exitCode: 0, signal: null, stdout: `${asset}: OK\n`, stderr: '' });
    });

    test('fails for a damaged archive', async () => {
      const folder = madeUpRelease();
      writeFileSync(join(folder, asset), 'damaged');

      const run = await runCommand(command, folder);

      expect(run.exitCode).not.toBe(0);
      expect(run.stdout).toContain(`${asset}: FAILED`);
    });

    test('does not print OK when SHA256SUMS lists no line for the archive', async () => {
      const folder = madeUpRelease();
      writeFileSync(join(folder, 'SHA256SUMS'), '');

      const run = await runCommand(command, folder);

      // Some versions of the tool end with 0 on an empty list, so the page's "OK" is what counts:
      // nothing printed on stdout, and the tool's own complaint is not a crash
      expect(run.stdout).toBe('');
      expect(run.signal).toBeNull();
    });
  });
});

describe('its Homebrew commands', () => {
  test('each name the formula, or the tap for adding and removing it', () => {
    expect(BREW_COMMANDS.length).toBeGreaterThan(0);
    expect(BREW_COMMANDS.filter((command) => !namesBfloo(command))).toEqual([]);
  });

  test('install, trust, upgrade and uninstall the formula, then untap', () => {
    expect(BREW_COMMANDS).toEqual(
      expect.arrayContaining([
        `brew install ${FORMULA}`,
        `brew trust --formula ${FORMULA}`,
        `brew upgrade ${FORMULA}`,
        `brew uninstall ${FORMULA}`,
        `brew untap ${TAP_NAME}`
      ])
    );
  });
});
