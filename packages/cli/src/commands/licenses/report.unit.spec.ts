// `renderLicences`, read whole as a person sees it, on a small made-up program: the list of what is
// inside, and with the texts every part after it, each text to the letter

import { describe, expect, test } from 'bun:test';

import { Licences_Schema } from '../../licences/schema.ts';
import { render } from '../../output/terminal.ts';
import { renderLicences } from './report.ts';

// Bfloo's own part
const BFLOO = {
  name: 'Bfloo',
  version: '1.2.3',
  licence: 'Apache 2.0',
  source: 'https://example.com/bfloo',
  texts: ['apache']
};

// Bun itself, as one of its parts
const BUN = {
  name: 'Bun',
  version: '1.4.5',
  licence: 'MIT',
  source: 'https://example.com/bun',
  texts: ['mit']
};

// The texts, by the keys the parts have them under: one is moved in by its author, one is long
const TEXTS = {
  apache: ['      Apache License', '', 'Copyright 2026 Ann'],
  mit: ['MIT License', '', 'Permission is hereby granted, free of charge, to any person'],
  lgpl: ['GNU LIBRARY GENERAL PUBLIC LICENSE', '\t\tVersion 2'],
  mpl: ['Mozilla Public License']
};

// The program: of Bun's three parts, one asks that a changed one can take its place, one where its
// source is; and an npm package
const INSIDE = Licences_Schema.parse({
  bfloo: BFLOO,
  bun: {
    itself: BUN,
    parts: [
      {
        name: 'The engine',
        licence: 'LGPL 2',
        source: 'https://example.com/engine',
        asks: 'change',
        texts: ['lgpl']
      },
      {
        name: 'styles',
        version: '0.3.5',
        licence: 'MPL 2.0',
        source: 'https://example.com/styles',
        asks: 'source',
        note: 'A port of it is inside.',
        texts: ['mpl']
      },
      {
        name: 'both',
        version: '2.0.0',
        licence: 'MIT or Apache 2.0',
        source: 'https://example.com/both',
        texts: ['mit', 'apache']
      }
    ]
  },
  packages: [
    {
      name: 'pg',
      version: '8.23.1',
      licence: 'MIT',
      source: 'https://example.com/pg',
      texts: ['mit']
    }
  ],
  texts: TEXTS
});

// A program whose Bun has a part under each of these licences, none of which asks for more
function withParts(licences: readonly string[]) {
  const parts = licences.map((licence) => ({ ...BUN, licence }));
  return Licences_Schema.parse({
    bfloo: BFLOO,
    bun: { itself: BUN, parts },
    packages: [],
    texts: TEXTS
  });
}

// The rule above each part
const RULE = '────────────────────────────────────────────────────────────────────────';

describe('renderLicences', () => {
  test('lists Bun with each part that asks for more, the npm packages, and how to see the texts', () => {
    expect(render(renderLicences(INSIDE, false), 0)).toBe(
      [
        'bfloo licenses · Apache 2.0 · Bun and 1 npm package are inside',
        '',
        '  Bun 1.4.5         MIT',
        '  ├─ The engine     LGPL 2',
        '  ├─ styles 0.3.5   MPL 2.0',
        '  └─ 1 other part   MIT and Apache 2.0',
        '  npm packages',
        '  └─ pg 8.23.1      MIT',
        '',
        '  Next: bfloo licenses --full adds the text of every licence.',
        ''
      ].join('\n')
    );
  });

  test.each([
    { licences: ['ISC', 'MIT', 'MIT'], words: '3 other parts   MIT and ISC' },
    {
      licences: ['BSD 2-Clause', 'MIT', 'zlib', 'ISC', 'BSD 3-Clause or MIT', 'Apache 2.0 or MIT'],
      words: '6 other parts   MIT, BSD, zlib, ISC and others'
    },
    {
      licences: ['(Apache 2.0 or MIT) and BSD 3-Clause', 'Perl / MIT', 'MIT'],
      words: '3 other parts   MIT, Apache 2.0, BSD and Perl'
    }
  ])(
    'names the most common licences of the other parts, each choice and every BSD counted: $words',
    ({ licences, words }) => {
      const text = render(renderLicences(withParts(licences), false), 0);

      expect(text).toContain(`\n  └─ ${words}\n`);
    }
  );

  test('adds every part after the list with its texts, and what its licence or its authors ask to say', () => {
    const text = render(renderLicences(INSIDE, true), 0);

    expect(text).toBe(
      [
        'bfloo licenses · Apache 2.0 · Bun and 1 npm package are inside',
        '',
        '  Bun 1.4.5         MIT',
        '  ├─ The engine     LGPL 2',
        '  ├─ styles 0.3.5   MPL 2.0',
        '  └─ 1 other part   MIT and Apache 2.0',
        '  npm packages',
        '  └─ pg 8.23.1      MIT',
        '',
        RULE,
        'Bfloo 1.2.3 · Apache 2.0 · https://example.com/bfloo',
        '',
        '      Apache License',
        '',
        'Copyright 2026 Ann',
        '',
        RULE,
        'Bun 1.4.5 · MIT · https://example.com/bun',
        '',
        'MIT License',
        '',
        'Permission is hereby granted, free of charge, to any person',
        '',
        RULE,
        'The engine · LGPL 2',
        '',
        'The source of the version inside: https://example.com/engine',
        'How to run bfloo with a changed one: https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/licenses.md#run-bfloo-with-a-changed-bun',
        '',
        'GNU LIBRARY GENERAL PUBLIC LICENSE',
        '\t\tVersion 2',
        '',
        RULE,
        'styles 0.3.5 · MPL 2.0',
        '',
        'A port of it is inside.',
        'The source of the version inside: https://example.com/styles',
        '',
        'Mozilla Public License',
        '',
        RULE,
        'both 2.0.0 · MIT or Apache 2.0 · https://example.com/both',
        '',
        'MIT License',
        '',
        'Permission is hereby granted, free of charge, to any person',
        '',
        '      Apache License',
        '',
        'Copyright 2026 Ann',
        '',
        RULE,
        'pg 8.23.1 · MIT · https://example.com/pg',
        '',
        'MIT License',
        '',
        'Permission is hereby granted, free of charge, to any person',
        ''
      ].join('\n')
    );
  });

  test('never wraps a line of a text on a narrow terminal', () => {
    expect(render(renderLicences(INSIDE, true), 0, 30)).toContain(
      '\nMIT License\n\nPermission is hereby granted, free of charge, to any person\n'
    );
  });

  // Each width is one where a line would end inside `Apache 2.0`
  test.each([
    { place: 'the list', width: 34 },
    { place: 'the line above the texts', width: 28 }
  ])('never breaks a licence’s name on a narrow terminal, in $place', ({ width }) => {
    const text = render(renderLicences(INSIDE, true), 0, width);

    expect(text).toContain('Apache 2.0');
    expect(text).not.toContain('Apache\n');
  });

  test('throws for a part whose text is not there, naming both', () => {
    const { mit: _, ...others } = TEXTS;
    const broken = { ...INSIDE, texts: others };

    expect(() => renderLicences(broken, true)).toThrow(
      new Error('The licence text mit of Bun is not there.')
    );
  });
});
