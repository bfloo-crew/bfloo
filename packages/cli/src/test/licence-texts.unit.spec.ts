// How scripts/licence-texts.ts finds the licence texts of what goes into the program: the files and
// the README sections that hold one, the packages the bundler really put in, and the file made of
// them, which a package without a text, or under a licence nobody looked at, keeps from being made.
// The spec lives in src/ because lint refuses a spec anywhere else (docs/testing/README.md, "Where
// the files live")

import { describe, expect, test } from 'bun:test';

import {
  decodeText,
  holdsLicence,
  isLicenceFile,
  keepTexts,
  licenceName,
  licenceTexts,
  npmPart,
  type PackageFolder,
  packagesInside,
  programLicences,
  textLines
} from '../../scripts/licence-texts.ts';

// A README whose licence section is a whole licence, between two other sections
const README = `# pgpass

Reads the file.

## License

Copyright (c) 2013-2016 Hannes Hörl

Permission is hereby granted, free of charge.

## Thanks

To everybody.
`;

// A package's folder with these files
function folder(files: Record<string, string>): PackageFolder {
  return { names: Object.keys(files), read: (name) => files[name] ?? '' };
}

// The folder of an npm package under a licence, with these files beside its package.json
function npmFolder(name: string, license: string, files: Record<string, string>): PackageFolder {
  return folder({ 'package.json': JSON.stringify({ name, version: '1.2.3', license }), ...files });
}

// The words by which the MIT licence gives its permission, as short as a text can be
const MIT = 'Permission is hereby granted';

// Bfloo's own part, as small as it can be
const OWN = {
  name: 'Bfloo',
  version: '0.3.0',
  licence: 'Apache 2.0',
  source: 'https://github.com/bfloo-crew/bfloo',
  texts: ['TERMS AND CONDITIONS FOR USE, REPRODUCTION']
};

// The file of Bun's texts, for a Bun with no parts
const BUN = {
  itself: {
    name: 'Bun',
    version: '1.4.5',
    licence: 'MIT',
    source: 'https://github.com/oven-sh/bun',
    texts: ['b0b0b0b0b0b0']
  },
  parts: [],
  texts: { b0b0b0b0b0b0: ['Bun’s text'] }
};

describe('isLicenceFile', () => {
  test.each([
    { name: 'LICENSE' },
    { name: 'LICENCE.md' },
    { name: 'license.txt' },
    { name: 'LICENSE-MIT' },
    { name: 'LICENSE.chrome' },
    { name: 'COPYING.LIB' },
    { name: 'COPYRIGHT' },
    { name: 'NOTICE' },
    { name: 'UNLICENSE' },
    { name: 'MIT-LICENSE.txt' },
    { name: 'ThirdPartyNotices.txt' }
  ])('takes $name', ({ name }) => {
    expect(isLicenceFile(name)).toBe(true);
  });

  test.each([
    { name: 'license.js' },
    { name: 'license-metadata.json' },
    { name: 'copyright.rs' },
    { name: 'licensing.md' },
    { name: 'README.md' }
  ])('leaves out $name', ({ name }) => {
    expect(isLicenceFile(name)).toBe(false);
  });
});

describe('decodeText', () => {
  test.each([
    { form: 'UTF-8', bytes: [0x48, 0xc3, 0xb6, 0x72, 0x6c] },
    { form: 'Latin-1', bytes: [0x48, 0xf6, 0x72, 0x6c] },
    { form: 'UTF-16, low byte first', bytes: [0xff, 0xfe, 0x48, 0, 0xf6, 0, 0x72, 0, 0x6c, 0] },
    { form: 'UTF-16, high byte first', bytes: [0xfe, 0xff, 0, 0x48, 0, 0xf6, 0, 0x72, 0, 0x6c] }
  ])('reads a file in $form', ({ bytes }) => {
    expect(decodeText(Uint8Array.from(bytes))).toBe('Hörl');
  });

  test('keeps a file in UTF-8 that holds the sign for a broken letter', () => {
    expect(decodeText(new TextEncoder().encode('Hörl \uFFFD'))).toBe('Hörl \uFFFD');
  });
});

describe('licenceTexts', () => {
  test('takes every licence file, in the order of their names', () => {
    const files = { NOTICE: 'a notice', 'index.js': 'code', 'LICENSE-MIT': 'mit', LICENSE: 'main' };

    expect(licenceTexts(folder(files))).toEqual(['main', 'mit', 'a notice']);
  });

  test('takes the licence section of the README when no file holds a licence', () => {
    expect(licenceTexts(folder({ 'README.md': README }))).toEqual([
      '\nCopyright (c) 2013-2016 Hannes Hörl\n\nPermission is hereby granted, free of charge.\n'
    ]);
  });

  test('leaves the README alone when a file holds the licence', () => {
    expect(licenceTexts(folder({ 'README.md': README, LICENSE: 'main' }))).toEqual(['main']);
  });

  test.each([
    { holding: 'no permission', section: 'Copyright (c) 2013 Hannes Hörl. MIT.' },
    { holding: 'no copyright line', section: 'Permission is hereby granted, free of charge.' },
    {
      holding: 'only a word about the licence',
      section: 'See the LICENSE file for copyright and permission notice.'
    }
  ])('finds nothing in a README section with $holding', ({ section }) => {
    expect(licenceTexts(folder({ 'README.md': `## License\n\n${section}\n` }))).toEqual([]);
  });

  test('takes a README section whole past a # in its block of code', () => {
    const section =
      '```\n# Copyright 2020 Ann\nPermission is hereby\ngranted, free of charge.\n```';

    expect(licenceTexts(folder({ 'README.md': `# License\n${section}\n# Thanks\n` }))).toEqual([
      section
    ]);
  });

  test('takes the section of the README that has one, when another comes before it', () => {
    const files = { 'README.de.md': '# pgpass\n', 'README.md': README };

    expect(licenceTexts(folder(files))).toEqual([
      '\nCopyright (c) 2013-2016 Hannes Hörl\n\nPermission is hereby granted, free of charge.\n'
    ]);
  });

  test('puts the README’s licence before a notice, which gives none itself', () => {
    expect(licenceTexts(folder({ NOTICE: 'a notice', 'README.md': README }))).toEqual([
      '\nCopyright (c) 2013-2016 Hannes Hörl\n\nPermission is hereby granted, free of charge.\n',
      'a notice'
    ]);
  });

  test.each([
    { holding: 'only an empty licence file', name: 'LICENSE', text: ' \n' },
    { holding: 'only a notice', name: 'NOTICE', text: 'a notice' },
    { holding: 'only a copyright file', name: 'COPYRIGHT', text: 'Copyright 2020 Ann' }
  ])('finds nothing in a package with $holding', ({ name, text }) => {
    expect(licenceTexts(folder({ [name]: text }))).toEqual([]);
  });

  test('finds nothing in a package that only names its licence', () => {
    expect(licenceTexts(folder({ 'package.json': '{}', 'index.js': '// MIT' }))).toEqual([]);
  });
});

describe('licenceName', () => {
  test.each([
    { expression: 'MIT', name: 'MIT' },
    { expression: 'Apache-2.0', name: 'Apache 2.0' },
    { expression: 'BSD-3-Clause', name: 'BSD 3-Clause' },
    { expression: 'MIT OR Apache-2.0', name: 'MIT or Apache 2.0' },
    { expression: 'MIT/Apache-2.0', name: 'MIT or Apache 2.0' },
    { expression: '(MIT AND Zlib)', name: 'MIT and zlib' },
    {
      expression: '(MIT OR Apache-2.0) AND BSD-3-Clause',
      name: '(MIT or Apache 2.0) and BSD 3-Clause'
    },
    { expression: 'Apache-2.0 WITH LLVM-exception', name: 'Apache 2.0 with LLVM exception' }
  ])('says $expression as $name', ({ expression, name }) => {
    expect(licenceName(expression)).toBe(name);
  });
});

describe('holdsLicence', () => {
  test.each([
    { licence: 'MIT', texts: [`Copyright 2020 Ann\n\n${MIT}, free of charge`], holds: true },
    { licence: 'MIT', texts: ['Permission is hereby\n  granted, free of charge'], holds: true },
    { licence: 'MIT', texts: ['Mozilla Public License Version 2.0'], holds: false },
    { licence: 'MIT', texts: ['Licensed under the MIT license, see LICENSE-MIT.'], holds: false },
    { licence: 'MIT', texts: [], holds: false },
    { licence: 'MIT or Apache 2.0', texts: [MIT], holds: true },
    { licence: 'MIT and Apache 2.0', texts: [MIT], holds: false },
    { licence: 'MIT and Apache 2.0', texts: [MIT, ...OWN.texts], holds: true },
    { licence: '(MIT or Apache 2.0) and ISC', texts: ['Permission to use, copy'], holds: false },
    { licence: '(MIT or Apache 2.0) and ISC', texts: [MIT], holds: false },
    {
      licence: '(MIT or Apache 2.0) and ISC',
      texts: [MIT, 'Permission to use, copy'],
      holds: true
    },
    { licence: '((MIT or ISC) and zlib) or MPL 2.0', texts: [MIT], holds: false },
    { licence: 'MIT and zlib', texts: [MIT], holds: false },
    { licence: 'MIT / zlib', texts: [MIT], holds: false },
    {
      licence: 'zlib',
      texts: ['2. Altered source versions must be plainly marked as such'],
      holds: true
    },
    { licence: 'LGPL 2', texts: ['under the GNU Library General Public License'], holds: false },
    { licence: 'MPL 2.0', texts: ['subject to the Mozilla Public License, v. 2.0'], holds: false },
    { licence: 'a licence not known here', texts: ['its text'], holds: true },
    { licence: 'a licence not known here', texts: [], holds: false }
  ])('says $holds for $licence with $texts', ({ licence, texts, holds }) => {
    expect(holdsLicence(licence, texts)).toBe(holds);
  });
});

describe('packagesInside', () => {
  // The bundler's list of one output, made in `/work/packages/cli`: each file and its bytes in it
  const metafile = {
    inputs: {},
    outputs: {
      './main.js': {
        inputs: {
          'src/main.ts': { bytesInOutput: 900 },
          '../../node_modules/.bun/pg@8.23.1/node_modules/pg/lib/index.js': { bytesInOutput: 40 },
          '../../node_modules/.bun/pg@8.23.1/node_modules/pg/lib/query.js': { bytesInOutput: 7 },
          '../../node_modules/.bun/pg@7.0.0/node_modules/pg/index.js': { bytesInOutput: 1 },
          '../../node_modules/@scope/tool/index.js': { bytesInOutput: 12 },
          '../../node_modules/dropped/index.js': { bytesInOutput: 0 },
          '../words/src/words.ts': { bytesInOutput: 30 }
        }
      }
    }
  };

  test('gives the folder of each package with a byte in the output, each version for itself', () => {
    expect(packagesInside(metafile, '/work/packages/cli')).toEqual([
      '/work/node_modules/.bun/pg@7.0.0/node_modules/pg',
      '/work/node_modules/.bun/pg@8.23.1/node_modules/pg',
      '/work/node_modules/@scope/tool'
    ]);
  });

  // A binary built into a folder that is itself inside `node_modules`, so no path there names it
  test('finds a package whose path does not say it is in node_modules', () => {
    const beside = {
      outputs: { './main.js': { inputs: { '../pg/index.js': { bytesInOutput: 1 } } } }
    };

    expect(packagesInside(beside, '/work/node_modules/out')).toEqual(['/work/node_modules/pg']);
  });
});

describe('npmPart', () => {
  test('makes a part of a package, with its page at that version', () => {
    expect(npmPart(npmFolder('@scope/tool', 'BSD-2-Clause', { LICENSE: 'text' }))).toEqual({
      part: {
        name: '@scope/tool',
        version: '1.2.3',
        licence: 'BSD 2-Clause',
        source: 'https://www.npmjs.com/package/@scope/tool/v/1.2.3',
        texts: ['text']
      }
    });
  });

  test('names a package that holds no licence text', () => {
    expect(npmPart(npmFolder('pgpass', 'MIT', {}))).toEqual({
      problem: 'pgpass 1.2.3 (MIT) holds no licence text, in a file or in its README'
    });
  });
});

describe('textLines', () => {
  test('keeps the words and leaves out what only a file or a printer needs', () => {
    const text = '\uFEFFThe Licence  \r\n\r\n\tone\ttab\r\n\f  page two\rlast\n \n';

    expect(textLines(text)).toEqual(['The Licence', '', '\tone\ttab', '  page two', 'last']);
  });

  test('leaves out blank lines before the first word', () => {
    expect(textLines('\n \n  The Licence\n')).toEqual(['  The Licence']);
  });

  test('gives no lines for a text without a word', () => {
    expect(textLines(' \n\n')).toEqual([]);
  });
});

// The keys below are the first 12 characters that `shasum -a 256` gives for each text
describe('keepTexts', () => {
  const part = { licence: 'MIT', source: 'https://example.com/' };
  const kept = keepTexts([
    { ...part, name: 'one', texts: ['shared', 'own'] },
    { ...part, name: 'two', texts: ['shared\r\n', 'shared'] }
  ]);

  test('keeps a text that parts share once, and each part’s texts in their order', () => {
    expect(kept).toEqual({
      parts: [
        { ...part, name: 'one', texts: ['a4d26868017c', '5b3975651c3c'] },
        { ...part, name: 'two', texts: ['a4d26868017c'] }
      ],
      texts: { '5b3975651c3c': ['own'], a4d26868017c: ['shared'] }
    });
  });

  test('sorts the texts by their keys, so the same parts make the same file', () => {
    expect(Object.keys(kept.texts)).toEqual(['5b3975651c3c', 'a4d26868017c']);
  });
});

describe('programLicences', () => {
  test('makes the program’s file of Bfloo, Bun and the packages, by their names', () => {
    const made = programLicences(OWN, BUN, [
      npmFolder('zod', 'MIT', { LICENSE: `${MIT}: zod` }),
      npmFolder('pg', 'MIT', { LICENSE: `${MIT}: pg` })
    ]);

    expect(made).toEqual({
      licences: {
        bfloo: { ...OWN, texts: ['db921d14c725'] },
        bun: { itself: BUN.itself, parts: [] },
        packages: [
          {
            name: 'pg',
            version: '1.2.3',
            licence: 'MIT',
            source: 'https://www.npmjs.com/package/pg/v/1.2.3',
            texts: ['f0efcd28f1d8']
          },
          {
            name: 'zod',
            version: '1.2.3',
            licence: 'MIT',
            source: 'https://www.npmjs.com/package/zod/v/1.2.3',
            texts: ['16feae756535']
          }
        ],
        texts: {
          b0b0b0b0b0b0: ['Bun’s text'],
          db921d14c725: ['TERMS AND CONDITIONS FOR USE, REPRODUCTION'],
          f0efcd28f1d8: ['Permission is hereby granted: pg'],
          '16feae756535': ['Permission is hereby granted: zod']
        }
      }
    });
  });

  test('refuses every package without a text or under a licence nobody looked at', () => {
    const made = programLicences(OWN, BUN, [
      npmFolder('bare', 'MIT', {}),
      npmFolder('pointing', 'MIT', { LICENSE: 'See the website.' }),
      npmFolder('fine', 'ISC', { LICENSE: 'Permission to use, copy' }),
      npmFolder('copyleft', 'GPL-3.0-only', { LICENSE: MIT }),
      npmFolder('several', 'MIT AND GPL-3.0-only', { LICENSE: MIT }),
      npmFolder('ticked', '✓', { LICENSE: MIT }),
      folder({ 'package.json': '{ "name": "silent", "version": "1.2.3" }', LICENSE: MIT }),
      folder({
        'package.json': '{ "name": "old", "version": "1.2.3", "license": { "type": "MIT" } }',
        LICENSE: MIT
      })
    ]);

    expect(made).toEqual({
      problems: [
        'bare 1.2.3 (MIT) holds no licence text, in a file or in its README',
        'pointing 1.2.3 (MIT) holds no licence text, in a file or in its README',
        'copyleft 1.2.3 is under GPL 3.0-only, which may ask for more than its text',
        'several 1.2.3 is under MIT and GPL 3.0-only, which may ask for more than its text',
        'ticked 1.2.3 is under ✓, which may ask for more than its text',
        'silent 1.2.3 names no licence in its package.json',
        'old 1.2.3 names no licence in its package.json'
      ]
    });
  });

  test('refuses a program whose own licence is not there', () => {
    expect(programLicences({ ...OWN, texts: [] }, BUN, [])).toEqual({
      problems: ['Bfloo 0.3.0 (Apache 2.0) holds no licence text, in a file or in its README']
    });
  });

  test.each([
    { license: 'MIT OR GPL-3.0-only' },
    { license: 'MIT AND ISC' },
    { license: '(MIT OR GPL-3.0-only) AND ISC' }
  ])('takes a package under $license, as nothing it asks for is missing', ({ license }) => {
    const LICENSE = `${MIT}\n\nPermission to use, copy`;
    const made = programLicences(OWN, BUN, [npmFolder('pg', license, { LICENSE })]);

    expect(made).toHaveProperty('licences.packages.0.name', 'pg');
  });
});
