// A drift check: `licences/bun.json`, the licence texts of what Bun is made of, is for the version of
// Bun this repository is pinned to, and names the parts that ask for more than their text. The
// script that writes it, scripts/bun-licences.ts, downloads all it needs, so no spec runs it. The
// spec lives in src/ because lint refuses a spec anywhere else (docs/testing/README.md, "Where the
// files live")

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

import { holdsLicence } from '../../scripts/licence-texts.ts';
import { Licences_BunSchema } from '../licences/schema.ts';

// The CLI's package folder
const PACKAGE = join(import.meta.dir, '../..');

// The file, in the one shape it may have
const bun = Licences_BunSchema.parse(
  JSON.parse(readFileSync(join(PACKAGE, 'licences/bun.json'), 'utf8'))
);

// The root package.json's `packageManager`, the Bun version the repository pins
const { packageManager } = z
  .object({ packageManager: z.string() })
  .parse(JSON.parse(readFileSync(join(PACKAGE, '../../package.json'), 'utf8')));

describe('licences/bun.json', () => {
  test('is for the pinned Bun: after a new one, run `bun scripts/bun-licences.ts`', () => {
    expect(`bun@${bun.itself.version}`).toBe(packageManager);
  });

  test('holds the text of every key, and no text that no part has', () => {
    const named = [bun.itself, ...bun.parts].flatMap(({ texts }) => texts);

    expect([...new Set(named)].toSorted()).toEqual(Object.keys(bun.texts));
    expect(Object.values(bun.texts).filter((lines) => lines.length === 0)).toEqual([]);
  });

  // A part that is new here asks more of whoever passes bfloo on, so a person reads its licence, and
  // manual/cli/licenses.md, before its row
  test('names the parts that ask for more than their text', () => {
    const asking = bun.parts
      .filter(({ asks }) => asks !== undefined)
      .map(({ name, licence, asks }) => `${name}, ${licence}: ${asks}`);

    expect(asking).toEqual([
      'Code of others in Bun’s files, LGPL 2 and others: change',
      'cssparser, MPL 2.0: source',
      'domain-browser, Artistic 2.0: source',
      'dtoa-short, MPL 2.0: source',
      'JavaScriptCore and WebKit, LGPL 2: change',
      'Lightning CSS, MPL 2.0: source',
      'Mozilla’s list of certificates, MPL 2.0: source',
      'selectors, MPL 2.0: source',
      'Servo, MPL 2.0: source',
      'TinyCC, LGPL 2.1: change'
    ]);
  });

  test('holds for each part the text of the licence it is listed under', () => {
    const lacking = [bun.itself, ...bun.parts]
      .filter(({ licence, texts }) => {
        return !holdsLicence(
          licence,
          texts.map((key) => (bun.texts[key] ?? []).join('\n'))
        );
      })
      .map(({ name }) => name);

    expect(lacking).toEqual([]);
  });

  test('says where Bun’s own changes to TinyCC are, which its licence asks for', () => {
    const { itself, parts } = bun;

    expect(parts.find(({ name }) => name === 'TinyCC')?.note).toBe(
      `Bun changes it with these patches: ${itself.source}/patches/tinycc`
    );
  });

  test('says for libjpeg-turbo what its licence asks for, as manual/cli/licenses.md does', () => {
    const manual = readFileSync(join(PACKAGE, '../../manual/cli/licenses.md'), 'utf8');
    const said = 'this software is based in part on the work of the Independent JPEG Group.';

    expect(bun.parts.find(({ name }) => name === 'libjpeg-turbo')?.note?.toLowerCase()).toStartWith(
      said.toLowerCase()
    );
    expect(manual.replace(/\s+/g, ' ')).toContain(said);
  });

  test('links the source of each of those at a version, not of whatever is newest', () => {
    const newest = bun.parts
      .filter(({ asks, source, version }) => {
        return asks !== undefined && !source.includes('/tree/') && !source.endsWith(`${version}`);
      })
      .map(({ name }) => name);

    expect(newest).toEqual([]);
  });
});
