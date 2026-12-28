// How scripts/bun-lists.ts reads what Bun's source says is inside Bun, on small made-up files: a
// library's pin, the rows of the licence page, a lockfile, and the comments that carry a licence
// notice or say where code was taken from. The spec lives in src/ because lint refuses a spec
// anywhere else (docs/testing/README.md, "Where the files live")

import { describe, expect, test } from 'bun:test';

import {
  namedOrigins,
  packedPackages,
  pageParts,
  pinnedLibrary,
  sourceNotices
} from '../../scripts/bun-lists.ts';

describe('pinnedLibrary', () => {
  test('reads the repository and the commit that a constant above it holds', () => {
    const source = `
const OTHER_COMMIT = "1111111111111111111111111111111111111111";
const BROTLI_COMMIT = "db24a98aed38a16de78cc05ca15cdd8dc2a0d92d"; // v1.2.1

export const brotli = {
  source: () => ({ kind: "github-archive", repo: "google/brotli", commit: BROTLI_COMMIT }),
};
`;

    expect(pinnedLibrary(source)).toEqual({
      on: 'github',
      repo: 'google/brotli',
      ref: 'db24a98aed38a16de78cc05ca15cdd8dc2a0d92d'
    });
  });

  test('reads the folder of the patches Bun changes it with', () => {
    const source = `
const TINYCC_COMMIT = "05f0fafaa3be31e31d7b4b5c17dc60f62c991171";
export const tinycc = {
  source: () => ({ kind: "github-archive", repo: "oven-sh/tinycc", commit: TINYCC_COMMIT }),
  patches: ["patches/tinycc/tcc.h.patch"],
};
`;

    expect(pinnedLibrary(source)).toEqual({
      on: 'github',
      repo: 'oven-sh/tinycc',
      ref: '05f0fafaa3be31e31d7b4b5c17dc60f62c991171',
      patches: 'patches/tinycc'
    });
  });

  test('gives nothing for a part that is not taken from GitHub', () => {
    expect(pinnedLibrary('export const sqlite = { source: () => ({ kind: "in-tree" }) };')).toBe(
      undefined
    );
  });
});

describe('pageParts', () => {
  test('gives a part for each link of a row, under the row’s licence', () => {
    const page = `
| Library | License |
|---------|---------|
| [\`brotli\`](https://github.com/google/brotli) | MIT |
| Ports of [\`is-glob\`](https://github.com/x/is-glob) and [\`yaml\`](https://npmjs.com/package/yaml) | ISC |
| The crate [\`oxc-toml\`](https://crates.io/crates/oxc-toml) | MIT |
| [\`boringssl\`](https://boringssl.googlesource.com/boringssl/) | [several licenses](https://x.org/L) |
`;

    expect(pageParts(page)).toEqual([
      {
        name: 'brotli',
        licence: 'MIT',
        place: { on: 'github', repo: 'google/brotli', ref: 'HEAD' }
      },
      { name: 'is-glob', licence: 'ISC', place: { on: 'github', repo: 'x/is-glob', ref: 'HEAD' } },
      { name: 'yaml', licence: 'ISC', place: { on: 'npm', name: 'yaml' } },
      { name: 'oxc-toml', licence: 'MIT', place: { on: 'crates.io', name: 'oxc-toml' } },
      { name: 'boringssl', licence: 'several licences' }
    ]);
  });

  test('reads a link to a file or a folder at the version it names', () => {
    const row = '| [LLVM](https://github.com/llvm/llvm-project/blob/llvmorg-19.1.0/a.cpp) | MIT |';

    expect(pageParts(row)).toEqual([
      {
        name: 'LLVM',
        licence: 'MIT',
        place: { on: 'github', repo: 'llvm/llvm-project', ref: 'llvmorg-19.1.0' }
      }
    ]);
  });

  test('takes the credits, which name no licence, but no person’s page', () => {
    const page =
      '- A port of [@evanw](https://github.com/evanw)’s [esbuild](https://github.com/e/es).';

    expect(pageParts(page)).toEqual([
      { name: 'esbuild', place: { on: 'github', repo: 'e/es', ref: 'HEAD' } }
    ]);
  });

  test('leaves out a row that is about Windows alone', () => {
    expect(pageParts('| [`libuv`](https://github.com/libuv/libuv) (on Windows) | MIT |')).toEqual(
      []
    );
  });

  test.each([
    { words: 'Apache 2.0 licensed', licence: 'Apache 2.0' },
    { words: 'LGPL v2.1', licence: 'LGPL 2.1' },
    {
      words: 'dual-licensed under the Perl License or the MIT License',
      licence: 'Perl or MIT'
    },
    { words: 'dual-licensed under the BSD License or GPLv2 license', licence: 'BSD or GPL 2' },
    { words: '[license here](https://x.org/L)', licence: 'several licences' },
    { words: 'Apache 2.0 with LLVM exception', licence: 'Apache 2.0 with LLVM exception' }
  ])('says "$words" as $licence', ({ words, licence }) => {
    expect(pageParts(`| [a](https://github.com/a/a) | ${words} |`)).toEqual([
      { name: 'a', licence, place: { on: 'github', repo: 'a/a', ref: 'HEAD' } }
    ]);
  });
});

describe('packedPackages', () => {
  test('gives each package at each of its versions once, by its name', () => {
    const lock = `{
  "lockfileVersion": 1,
  "packages": {
    "util": ["util@0.12.5", "", {}, "sha512-q80="],
    "buffer": ["buffer@6.0.3", "", {}, "sha512-AQI="],
    "old/buffer": ["buffer@5.0.5", "", {}, "sha512-/w8="],
    "other/buffer": ["buffer@5.0.5", "", {}, "sha512-/w8="],
    "@scope/tool": ["@scope/tool@1.0.0", "", {}, "sha512-AAA="], // the last one
  },
}`;

    expect(packedPackages(lock)).toEqual([
      { name: '@scope/tool', version: '1.0.0', sha512: '0000' },
      { name: 'buffer', version: '5.0.5', sha512: 'ff0f' },
      { name: 'buffer', version: '6.0.3', sha512: '0102' },
      { name: 'util', version: '0.12.5', sha512: 'abcd' }
    ]);
  });

  test('throws for a package that the lockfile holds to no sha512', () => {
    const lock = '{ "packages": { "util": ["util@0.12.5", "", {}, "sha1-q80="] } }';

    expect(() => packedPackages(lock)).toThrow('sha512-');
  });
});

describe('namedOrigins', () => {
  test.each([
    { said: '// Ported from https://github.com/mafintosh/pump/blob/main/index.js' },
    { said: '/* A port of [pump](https://github.com/mafintosh/pump). */' },
    { said: '// This code is derived\n// from the following: https://github.com/mafintosh/pump.' },
    { said: '// https://github.com/mafintosh/pump/index.js\n// MIT License' }
  ])('reads the repository in $said', ({ said }) => {
    expect(namedOrigins([['src/pump.ts', `${said}\nexport {};\n`]])).toEqual(['mafintosh/pump']);
  });

  test('reads every repository a sentence of a Markdown file says code is derived from', () => {
    const readme =
      '# CSS\n\nThis code is derived from [Lightning CSS](https://github.com/parcel/css) and ' +
      '[Servo](https://github.com/servo/servo). See https://github.com/x/docs for more.\n';

    expect(namedOrigins([['src/css/README.md', readme]])).toEqual(['parcel/css', 'servo/servo']);
  });

  test('gives a repository once, however its letters are written', () => {
    const files: [string, string][] = [
      ['a.rs', '// Copied from https://github.com/WebKit/WebKit\n'],
      ['b.rs', '// Copied from https://github.com/webkit/webkit\n']
    ];

    expect(namedOrigins(files)).toEqual(['WebKit/WebKit']);
  });

  test('leaves out a link that nothing says code was taken from', () => {
    const files: [string, string][] = [
      ['a.ts', '// See https://github.com/x/issues/1. Copied from the line above.\n'],
      ['b.ts', 'const copied = "https://github.com/x/y";\n']
    ];

    expect(namedOrigins(files)).toEqual([]);
  });
});

describe('sourceNotices', () => {
  test('gives a notice once, without its comment marks, and says which files hold it', () => {
    const block =
      '/*\n * Copyright (c) 2020 Oleg\n *   Permission is hereby granted.\n */\nint a;\n';

    expect(
      sourceNotices([
        ['src/a.h', block],
        ['src/b.h', `#pragma once\n${block}`]
      ])
    ).toEqual([
      'In src/a.h and 1 more:\n\nCopyright (c) 2020 Oleg\n  Permission is hereby granted.'
    ]);
  });

  test('joins a notice that blank lines cut into several comments', () => {
    const text =
      '// Copyright Node.js contributors.\n\n// THE SOFTWARE IS PROVIDED "AS IS".\n\n#include "a.h"\n';

    expect(sourceNotices([['src/a.cpp', text]])).toEqual([
      'In src/a.cpp:\n\nCopyright Node.js contributors.\n\nTHE SOFTWARE IS PROVIDED "AS IS".'
    ]);
  });

  test('keeps two notices apart when code stands between them', () => {
    const text = '// Copyright 2020 Oleg\nint a;\n\n// Copyright 2021 Kim\nint b;\n';

    expect(sourceNotices([['src/a.cpp', text]])).toEqual([
      'In src/a.cpp:\n\nCopyright 2020 Oleg',
      'In src/a.cpp:\n\nCopyright 2021 Kim'
    ]);
  });

  test.each([
    { comment: '// Vendored: minimatch (v26.3.0, ISC license), unmodified.' },
    { comment: '// acorn, Copyright (C) 2012-2022 by various contributors' },
    { comment: '// Licensed under the terms of a file elsewhere' },
    { comment: '// Copying, with or without modification, are permitted provided' },
    { comment: '// Permission is granted to anyone to use this software for any purpose' }
  ])('takes $comment', ({ comment }) => {
    expect(sourceNotices([['a.js', `${comment}\nlet a;\n`]])).toEqual([
      `In a.js:\n\n${comment.slice(3)}`
    ]);
  });

  test.each([
    { comment: '// Not a license to skip the check' },
    { comment: '// The author disclaims copyright to this source code.' },
    { comment: '// Reads the `license` field of a package.json' }
  ])('leaves out $comment', ({ comment }) => {
    expect(sourceNotices([['a.js', `${comment}\nlet a;\n`]])).toEqual([]);
  });
});
