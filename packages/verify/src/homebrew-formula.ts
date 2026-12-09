// The Homebrew formula of a release: `Formula/bfloo.rb` in the tap `bfloo-crew/homebrew-tap`,
// written from the release's tag, its `SHA256SUMS` and the repository's `LICENSE`. Every value
// that reaches the Ruby text is checked first (the tag by release-tag.ts, each checksum as 64
// lowercase hexadecimal characters, the asset names against the platform table), so nothing a
// release's files hold can become Ruby code. The reading is pure; homebrew-formula-write.ts is the
// entry the tap workflow runs

import { parseReleaseTag } from './release-tag.ts';
import { RELEASE_TARGETS } from './release-targets.ts';

/**
 * The tap's repository on GitHub, which the release workflow writes the formula to.
 */
export const TAP_REPOSITORY = 'bfloo-crew/homebrew-tap';

/**
 * The tap's name as a user types it: Homebrew drops the repository's `homebrew-` prefix, so
 * `bfloo-crew/homebrew-tap` is `bfloo-crew/tap`.
 */
export const TAP_NAME = TAP_REPOSITORY.replace('/homebrew-', '/');

/**
 * The formula's name, which is the command it installs: `brew install bfloo-crew/tap/bfloo`.
 */
export const FORMULA_NAME = 'bfloo';

/**
 * Which tags a formula may be written for: `final` for a release, written to the tap's `main`,
 * and `rehearse` for a release candidate, written to the tap's `rehearsal` branch only.
 */
export type FormulaMode = 'final' | 'rehearse';

// Where a release's files are downloaded from
const RELEASES_URL = 'https://github.com/bfloo-crew/bfloo/releases/download';

// The project's page, the formula's homepage
const HOMEPAGE = 'https://github.com/bfloo-crew/bfloo';

// The formula's one-line description, held to Homebrew's rules by `brew style` in the tap
// workflow: under 80 characters, no leading article and not the formula's own name
const DESCRIPTION = 'Reviews database migrations on a throwaway PostgreSQL';

// The file of a release that SHA256SUMS names besides the archives: it must be listed, and the
// formula does not use it
const INSTALL_SCRIPT = 'install.sh';

// One line of SHA256SUMS as `sha256sum` writes it in text mode: a checksum, two spaces, a name
const SUMS_LINE = /^(\S+) {2}(\S+)$/;

// A checksum as it may reach the formula
const SHA256 = /^[0-9a-f]{64}$/;

// The licences a formula may declare, as the first two lines of the licence file's text (spaces
// trimmed) and the SPDX id Homebrew's `license` takes
const LICENSES = [
  { id: 'Apache-2.0', firstLines: ['Apache License', 'Version 2.0, January 2004'] }
] as const;

// Homebrew's block for the first half of a platform's name (`darwin` in `darwin-arm64` is
// `on_macos`), in the order the formula lists them
const SYSTEM_BLOCKS = [
  { system: 'darwin', block: 'on_macos' },
  { system: 'linux', block: 'on_linux' }
] as const;

// Homebrew's block for the second half (`arm64` is `on_arm`), in the order each system lists them
const CPU_BLOCKS = [
  { cpu: 'arm64', block: 'on_arm' },
  { cpu: 'x64', block: 'on_intel' }
] as const;

/**
 * Reads a release's `SHA256SUMS` and holds it to the release's files: one line for each platform's
 * archive in {@link RELEASE_TARGETS} and one for `install.sh`, no other line, and no name twice.
 *
 * @param text - The file's text, as the release published it.
 * @returns Each file's checksum by its name, as `{ sums }`; or `{ problem }`, one sentence naming
 *   the line or the file that is wrong.
 */
export function parseSums(text: string): { sums: Map<string, string> } | { problem: string } {
  // 1. Each line read; the file ends with a newline, so its last piece is empty
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
  const sums = new Map<string, string>();
  for (const line of lines) {
    const match = SUMS_LINE.exec(line);
    if (!match)
      return { problem: `SHA256SUMS has a line that is no checksum line: '${echo(line)}'` };
    const [, sha256 = '', name = ''] = match;
    if (!SHA256.test(sha256)) {
      return {
        problem: `the checksum of ${echo(name)} in SHA256SUMS is not 64 lowercase hexadecimal characters`
      };
    }
    if (sums.has(name)) return { problem: `SHA256SUMS names ${echo(name)} twice` };
    sums.set(name, sha256);
  }

  // 2. The names it must hold, and nothing else
  const expected = [...RELEASE_TARGETS.map((target) => target.asset), INSTALL_SCRIPT];
  const missing = expected.filter((name) => !sums.has(name));
  if (missing.length > 0) return { problem: `SHA256SUMS does not name ${missing.join(', ')}` };
  const extra = [...sums.keys()].filter((name) => !expected.includes(name));
  if (extra.length > 0) {
    return { problem: `SHA256SUMS names a file the release does not make: ${extra.join(', ')}` };
  }
  return { sums };
}

/**
 * Finds the SPDX id of a licence from its file's text.
 *
 * @param text - The licence file's text.
 * @returns The id, as `{ license }`; or `{ problem }` when the text is none of the licences a
 *   formula is written with, which is never guessed.
 */
export function licenseId(text: string): { license: string } | { problem: string } {
  // The first two lines that are not empty, spaces trimmed
  const firstLines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, 2);
  const found = LICENSES.find(({ firstLines: lines }) =>
    lines.every((line, index) => firstLines[index] === line)
  );
  if (!found) return { problem: 'the licence file is no licence the formula knows (Apache-2.0)' };
  return { license: found.id };
}

/**
 * Writes the formula of a release.
 *
 * @param input - What the formula is written from.
 * @param input.tag - The release's tag, as the workflow was given it.
 * @param input.sums - The text of the release's `SHA256SUMS`.
 * @param input.license - The text of the repository's `LICENSE`.
 * @param input.mode - `final` for a release, `rehearse` for a release candidate; the other kind of
 * tag is refused.
 * @returns The formula's text, as `{ formula }`; or `{ problem }`, the first thing found wrong.
 * @throws {Error} When the platform table and the formula's blocks differ (a platform the formula
 * has no block for, or a block the table has no platform for): a bug.
 */
export function homebrewFormula(input: {
  tag: string;
  sums: string;
  license: string;
  mode: FormulaMode;
}): { formula: string } | { problem: string } {
  // 1. The tag, and the mode its kind needs
  const parsed = parseReleaseTag(input.tag);
  if ('problem' in parsed) return parsed;
  const { tag } = parsed;
  if (tag.candidate !== null && input.mode !== 'rehearse') {
    return {
      problem: `${tag.tag} is a release candidate: its formula is written in rehearse mode alone`
    };
  }
  if (tag.candidate === null && input.mode !== 'final') {
    return { problem: `${tag.tag} is a final release: its formula is written in final mode alone` };
  }

  // 2. The checksums and the licence
  const read = parseSums(input.sums);
  if ('problem' in read) return read;
  const license = licenseId(input.license);
  if ('problem' in license) return license;

  // 3. The blocks of each system, each holding its two processors' address and checksum
  const blocks = SYSTEM_BLOCKS.flatMap(({ system, block }) => [
    `  ${block} do`,
    ...CPU_BLOCKS.flatMap(({ cpu, block: cpuBlock }) => {
      const asset = assetOf(`${system}-${cpu}`);
      return [
        `    ${cpuBlock} do`,
        `      url "${RELEASES_URL}/${tag.tag}/${asset}"`,
        `      sha256 "${read.sums.get(asset)}"`,
        '    end'
      ];
    }),
    '  end',
    ''
  ]);

  // 4. The formula. Homebrew reads a final release's version from its tag in the addresses, and
  // its strict audit refuses one written out beside it; it reads a candidate's as `64`, from
  // `arm64` in the archives' names, so a candidate's is written out
  return {
    formula: [
      'class Bfloo < Formula',
      `  desc "${DESCRIPTION}"`,
      `  homepage "${HOMEPAGE}"`,
      ...(tag.candidate === null ? [] : [`  version "${tag.version}"`]),
      `  license "${license.license}"`,
      '',
      ...blocks,
      '  def install',
      '    bin.install "bfloo"',
      '  end',
      '',
      '  test do',
      '    assert_equal version.to_s, shell_output("#{bin}/bfloo --version").strip',
      '  end',
      'end',
      ''
    ].join('\n')
  };
}

// The archive of a platform the table must hold, named by Homebrew's halves of it. The table may
// hold no platform the formula leaves out either: a new one needs its block here first
function assetOf(platform: string): string {
  const served = SYSTEM_BLOCKS.flatMap(({ system }) =>
    CPU_BLOCKS.map(({ cpu }) => `${system}-${cpu}`)
  );
  const unserved = RELEASE_TARGETS.filter((row) => !served.includes(row.platform));
  if (unserved.length > 0) {
    throw new Error(
      `The formula has no block for ${unserved.map((row) => row.platform).join(', ')}`
    );
  }
  const target = RELEASE_TARGETS.find((row) => row.platform === platform);
  if (!target) throw new Error(`The platform table has no ${platform}, which the formula needs`);
  return target.asset;
}

// A text as one line between the quotes of a sentence: JSON's escapes for its control characters
function echo(text: string): string {
  return JSON.stringify(text).slice(1, -1);
}
