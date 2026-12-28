// The repository's own manual held to the manual's rules: every page under manual/ and the root
// README, so a broken link or anchor, a second H1 or a dated note fails here with the page named

import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { manualProblems } from './manual.ts';
import { RELEASE_BUN_VERSION } from './release-targets.ts';
import { ROOT } from './test/checks.ts';

// Every Markdown file under a folder, by path from the repository's root
function markdownUnder(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return markdownUnder(path);
    return entry.name.endsWith('.md') ? [path] : [];
  });
}

// Reads a file of the repository, or nothing when it is not a file
function read(path: string): string | undefined {
  const full = join(ROOT, path);
  return existsSync(full) && statSync(full).isFile() ? readFileSync(full, 'utf8') : undefined;
}

// The manual's own pages
const MANUAL_PAGES = markdownUnder('manual');

// The pages the CLI manual has, by name
const EXPECTED_PAGES = [
  'README',
  'install',
  'getting-started',
  'quick-start-drizzle',
  'quick-start-prisma',
  'quick-start-dbmate',
  'how-it-works',
  'init',
  'env',
  'ping',
  'review',
  'gate',
  'gate-rows',
  'licenses',
  'config',
  'github-action',
  'findings',
  'accepted-dangers',
  'exit-codes',
  'json',
  'migrate-command',
  'versioning'
];

// The manual's pages and the root README, which links into it
const PAGES = [...MANUAL_PAGES, 'README.md'];

// A version of Bun as a page names it: `Bun 1.4.5`, a link's words `[Bun](...) 1.4.5`, or the tag of
// its source in an address, `bun-v1.4.5`
const BUN_VERSION = /\b(?:Bun(?:\]\([^)]*\))? |bun-v)(\d+\.\d+\.\d+)/g;

describe('the manual', () => {
  test('has the pages of the CLI manual', () => {
    const expected = EXPECTED_PAGES.map((name) => `manual/cli/${name}.md`);

    expect(expected.filter((page) => !MANUAL_PAGES.includes(page))).toEqual([]);
  });

  test('lists every page in the index', () => {
    const index = read('manual/cli/README.md') ?? '';
    const missing = EXPECTED_PAGES.filter(
      (name) => name !== 'README' && !index.includes(`](${name}.md`)
    );

    expect(missing).toEqual([]);
  });

  test('passes the link, anchor, heading and dated-note rules, page by page', () => {
    const pages = new Map(PAGES.map((path) => [path, readFileSync(join(ROOT, path), 'utf8')]));

    expect(manualProblems(pages, new Set(MANUAL_PAGES), read)).toEqual([]);
  });

  test('names the version of Bun the repository pins wherever it names one, in words or in a link', () => {
    const named = PAGES.flatMap((path) =>
      [...(read(path) ?? '').matchAll(BUN_VERSION)].map(([, version]) => `${path}: ${version}`)
    );

    expect([...new Set(named)].toSorted()).toEqual([
      `manual/cli/install.md: ${RELEASE_BUN_VERSION}`,
      `manual/cli/licenses.md: ${RELEASE_BUN_VERSION}`
    ]);
  });
});
