// The drift check of a release's version: the three places that say what a release tag is (the
// reading of release-tag.ts, the build script's check of `--version`, and install.sh's `valid_tag`)
// are each tried with every text of one table, and each must say what the table says. The build
// script's check is the real `parseBuildOptions`, imported from the CLI's scripts folder, and the
// install script is run with `--version <text>`, with a `curl` that only logs and fails, so no
// download is made. The script runs under `sh` alone: install.integration.spec.ts runs every row of
// the table under sh, bash --posix and dash

import { describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { parseBuildOptions } from '../../cli/scripts/build-options.ts';
import { parseReleaseTag } from './release-tag.ts';
import { ROOT } from './test/checks.ts';
import { TAG_ROWS } from './test/release-tags.fixtures.ts';

// The script under test
const SCRIPT = join(ROOT, 'install.sh');

// The stand-in `curl`: logs that it was called and fails, as a download that cannot be made does
const CURL_STAND_IN = '#!/bin/sh\nprintf "%s\\n" "$*" >> "$FAKE_CURL_LOG"\nexit 22\n';

// The stand-in `uname`, which holds the script's platform check to x86-64 Linux on any host, so a
// tag that is taken always reaches the first `curl`
const UNAME_STAND_IN = '#!/bin/sh\ncase "$1" in\n  -s) echo Linux ;;\n  -m) echo x86_64 ;;\nesac\n';

// The stand-in `ldd`, which holds the same check to glibc
const LDD_STAND_IN = '#!/bin/sh\necho "ldd (GNU libc) 2.35"\n';

// What the install script does with a text given to `--version`: whether it refused the text as no
// tag (exit code 2, with its words), and whether it went on to ask curl for anything
async function installSays(text: string): Promise<{ refused: boolean; curlCalled: boolean }> {
  // 1. A folder with the stand-in curl, put first on the real PATH, and the script's own folders
  const root = tempFolder();
  const bin = join(root, 'bin');
  mkdirSync(bin);
  for (const [name, body] of [
    ['curl', CURL_STAND_IN],
    ['uname', UNAME_STAND_IN],
    ['ldd', LDD_STAND_IN]
  ]) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  const curlLog = join(root, 'curl.log');

  // 2. The script run from its file under `sh`, with a folder as the base so it asks for a download
  // at once when it takes the tag, and nowhere to install to but the case's own folder
  const run = await runProcess(['sh', SCRIPT, '--version', text], {
    cwd: root,
    env: {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      HOME: join(root, 'home'),
      BFLOO_INSTALL_DIR: join(root, 'install'),
      BFLOO_INSTALL_BASE_URL: `file://${join(root, 'releases')}`,
      FAKE_CURL_LOG: curlLog
    }
  });

  // 3. A tag refused is exit code 2 with the words; a tag taken fails later, on the stand-in curl
  const refused = run.exitCode === 2 && run.stderr.includes('is not a release tag');
  return { refused, curlCalled: existsSync(curlLog) && readFileSync(curlLog, 'utf8') !== '' };
}

describe('the three readers of a release tag', () => {
  test.each(TAG_ROWS)('release-tag.ts reads $what ($text) as the table says', ({ text, isTag }) => {
    const read = parseReleaseTag(text);

    expect('tag' in read).toBe(isTag);
  });

  // The build script takes the version without its `v`, so only a text that starts with one has a
  // version to hand it: `1.2.3` is a version, which the table rightly says is no tag
  test.each(TAG_ROWS.filter((row) => row.text.startsWith('v')))(
    "the build script's check reads $what ($text) without its v as the table says",
    ({ text, isTag }) => {
      const read = parseBuildOptions(['--version', text.slice(1)]);

      expect('options' in read).toBe(isTag);
    }
  );

  test.each(TAG_ROWS)(
    "install.sh's valid_tag takes or refuses $what ($text) as the table says, with no download",
    async ({ text, isTag }) => {
      const said = await installSays(text);

      // A tag is taken, so the script goes on to ask curl; no tag is refused before any call of it
      expect(said).toEqual({ refused: !isTag, curlCalled: isTag });
    }
  );
});
