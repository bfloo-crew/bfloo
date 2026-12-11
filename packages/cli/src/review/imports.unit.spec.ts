// What the review area imports (as of 2026-11-23): a record and its JSON are built here, by a
// program that draws nothing (the delivery worker, later), so a file of the area imports only the
// areas the record is made from. Lint holds the same in the table of areas (`eslint.config.js`);
// this holds it for a file lint's table might one day list by mistake

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The files of the area that ship: not a spec, not a fixture, not a backup copy
const SOURCES = readdirSync(import.meta.dir).filter(
  (name) => name.endsWith('.ts') && !name.includes('.spec.') && !name.includes('.fixtures.')
);

// What a file imports from: each `from '...'`, side-effect `import '...'` and `import('...')`,
// with the comment lines left out so a path named in a comment is not an import
function importedFrom(name: string): string[] {
  const text = readFileSync(join(import.meta.dir, name), 'utf8');
  const code = text
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
    .join('\n');
  return [...code.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].flatMap(
    (match) => match[1] ?? []
  );
}

// What the area may import: its own files, the areas a record is made from, `lib/sql-names.ts`
// (the names the equivalent SQL writes, as of 2026-12-11) and the runtime's
const ALLOWED = /^(\.\/|\.\.\/(diff|findings|snapshot|manual)\/|\.\.\/lib\/sql-names\.ts$|node:)/;

describe('the review area', () => {
  test('has the files of the record to look at', () => {
    expect(SOURCES).toContain('record.ts');
    expect(SOURCES).toContain('gate-record.ts');
    expect(SOURCES).toContain('record-json.ts');
  });

  test('imports only what a record is made from, nothing that draws', () => {
    const outside = SOURCES.flatMap((name) =>
      importedFrom(name)
        .filter((from) => !ALLOWED.test(from))
        .map((from) => `${name} imports ${from}`)
    );

    expect(outside).toEqual([]);
  });
});
