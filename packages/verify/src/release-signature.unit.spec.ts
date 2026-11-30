// What a macOS binary's signature says, read from `rcodesign print-signature-info`, and the
// problems against the signature the release makes: the five real outputs (the two as Bun made
// them refused, each for its own reasons; the two re-signed ones passing for their own platform;
// the unsigned one refused) and made-up ones, one condition each

import { describe, expect, test } from 'bun:test';

import {
  readSignature,
  RELEASE_SIGNATURE_IDENTIFIER,
  signatureProblems
} from './release-signature.ts';
import {
  SIGNATURE_ARM64_AS_BUN_MADE,
  SIGNATURE_ARM64_SIGNED,
  SIGNATURE_UNSIGNED,
  SIGNATURE_X64_AS_BUN_MADE,
  SIGNATURE_X64_SIGNED
} from './test/signature-info.fixtures.ts';

// A made-up output of one entry, in rcodesign's own form, from the code directory's fields: the
// identifier and the flags text as printed, and a `team_name` line when a team is given
function outputOf(directory: { identifier: string; flags: string; team?: string }): string {
  return [
    '- path: bfloo',
    '  entity:',
    '    mach_o:',
    '      signature:',
    '        code_directory:',
    `          flags: ${directory.flags}`,
    `          identifier: ${directory.identifier}`,
    ...(directory.team === undefined ? [] : [`          team_name: ${directory.team}`]),
    '          digest_type: sha256',
    '        cms: null',
    ''
  ].join('\n');
}

// The release's own signature, made up: what every other made-up output departs from by one thing
const RELEASE_SIGNATURE = { identifier: 'com.bfloo.cli', flags: 'CodeSignatureFlags(ADHOC)' };

describe('RELEASE_SIGNATURE_IDENTIFIER', () => {
  test('is the identifier the release signs with', () => {
    expect(RELEASE_SIGNATURE_IDENTIFIER).toBe('com.bfloo.cli');
  });
});

describe('readSignature', () => {
  test.each([
    {
      name: 'the arm64 binary as Bun made it',
      output: SIGNATURE_ARM64_AS_BUN_MADE,
      facts: { identifier: 'a.out', flags: ['ADHOC', 'LINKER_SIGNED'], team: undefined }
    },
    {
      name: 'the x64 binary as Bun made it',
      output: SIGNATURE_X64_AS_BUN_MADE,
      facts: { identifier: 'bun', flags: ['RUNTIME'], team: '7FRXF46ZSN' }
    },
    {
      name: 'the re-signed arm64 binary',
      output: SIGNATURE_ARM64_SIGNED,
      facts: { identifier: 'com.bfloo.cli', flags: ['ADHOC'], team: undefined }
    },
    {
      name: 'the re-signed x64 binary',
      output: SIGNATURE_X64_SIGNED,
      facts: { identifier: 'com.bfloo.cli', flags: ['ADHOC', 'RUNTIME'], team: undefined }
    }
  ])('reads the identifier, flags and team of $name', ({ output, facts }) => {
    expect(readSignature(output)).toEqual({ facts });
  });

  test('says an unsigned binary has no signature', () => {
    expect(readSignature(SIGNATURE_UNSIGNED)).toEqual({ problem: 'the binary has no signature' });
  });

  test('reads a team that YAML would take for a number as the text it is', () => {
    const output = outputOf({ ...RELEASE_SIGNATURE, team: '7000000000' });

    expect(readSignature(output)).toMatchObject({ facts: { team: '7000000000' } });
  });

  test('reads flags of one name and of three', () => {
    expect(
      readSignature(outputOf({ ...RELEASE_SIGNATURE, flags: 'CodeSignatureFlags(RUNTIME)' }))
    ).toMatchObject({ facts: { flags: ['RUNTIME'] } });
    expect(
      readSignature(
        outputOf({
          ...RELEASE_SIGNATURE,
          flags: 'CodeSignatureFlags(ADHOC | RUNTIME | FORCE_HARD)'
        })
      )
    ).toMatchObject({ facts: { flags: ['ADHOC', 'RUNTIME', 'FORCE_HARD'] } });
  });

  test.each([
    { name: 'an empty output', output: '', problem: 'the output is empty' },
    { name: 'a blank output', output: ' \n\n', problem: 'the output is empty' },
    {
      name: 'an output that is not YAML',
      output: 'a: [unclosed\n  - : :',
      problem: 'the output is not YAML'
    },
    {
      name: 'an error message in place of the output',
      output: 'Error: specified path is not of a recognized type\n',
      problem: 'the output is not a list of files'
    },
    {
      name: 'a mapping in place of a list',
      output: 'path: bfloo\nentity: {}\n',
      problem: 'the output is not a list of files'
    },
    {
      name: 'an empty list',
      output: '[]\n',
      problem: 'the output has 0 entries, a thin Mach-O has one'
    },
    {
      name: 'an entry with no entity',
      output: '- path: bfloo\n',
      problem: 'the entry is no thin Mach-O binary'
    },
    {
      name: 'an entry that is no Mach-O',
      output: '- path: bfloo\n  entity:\n    other: {}\n',
      problem: 'the entry is no thin Mach-O binary'
    },
    {
      name: 'an entry that is not a mapping',
      output: '- bfloo\n',
      problem: 'the entry is no thin Mach-O binary'
    },
    {
      name: 'a signature with no code directory',
      output: '- entity:\n    mach_o:\n      signature:\n        blob_count: 0\n',
      problem: 'the signature has no code directory'
    },
    {
      name: 'a code directory with no identifier',
      output:
        '- entity:\n    mach_o:\n      signature:\n        code_directory:\n          flags: x\n',
      problem: 'the code directory has no identifier'
    },
    {
      name: 'a code directory with no flags',
      output:
        '- entity:\n    mach_o:\n      signature:\n        code_directory:\n          identifier: a\n',
      problem: 'the code directory has no flags'
    },
    {
      name: 'a code directory whose identifier is a list',
      output:
        '- entity:\n    mach_o:\n      signature:\n        code_directory:\n          identifier: [a]\n          flags: x\n',
      problem: 'the code directory has no identifier'
    }
  ])('refuses $name', ({ output, problem }) => {
    expect(readSignature(output)).toEqual({ problem });
  });

  test.each([
    { flags: 'ADHOC', text: 'ADHOC' },
    { flags: 'CodeSignatureFlags()', text: 'CodeSignatureFlags()' },
    { flags: 'CodeSignatureFlags(0x0)', text: 'CodeSignatureFlags(0x0)' },
    { flags: 'CodeSignatureFlags(adhoc)', text: 'CodeSignatureFlags(adhoc)' },
    { flags: 'CodeSignatureFlags(ADHOC|RUNTIME)', text: 'CodeSignatureFlags(ADHOC|RUNTIME)' },
    // A YAML-quoted value, which the reader sees without its quotes
    { flags: "'CodeSignatureFlags(ADHOC | 0x20000)'", text: 'CodeSignatureFlags(ADHOC | 0x20000)' }
  ])('refuses the flags form $text, which it does not know', ({ flags, text }) => {
    expect(readSignature(outputOf({ ...RELEASE_SIGNATURE, flags }))).toEqual({
      problem: `the flags read '${text}', a form this reader does not know`
    });
  });

  test('refuses a team in a form it does not know', () => {
    const output = outputOf({ ...RELEASE_SIGNATURE, team: '[a, b]' });

    expect(readSignature(output)).toEqual({
      problem: 'the code directory names its team in a form this reader does not know'
    });
  });

  test('refuses two entries, as a fat binary prints', () => {
    const one = outputOf(RELEASE_SIGNATURE);

    expect(readSignature(one + one)).toEqual({
      problem: 'the output has 2 entries, a thin Mach-O has one'
    });
  });
});

describe('signatureProblems', () => {
  // The two binaries as Bun made them, each refused for its own reasons
  test('refuses the arm64 binary as Bun made it: the identifier a.out and a linker signature', () => {
    expect(signatureProblems(SIGNATURE_ARM64_AS_BUN_MADE, false)).toEqual([
      "the identifier is 'a.out', not 'com.bfloo.cli'",
      'the flags hold LINKER_SIGNED: a linker signed the binary'
    ]);
  });

  test('refuses the x64 binary as Bun made it: the identifier bun, no ADHOC and a team', () => {
    expect(signatureProblems(SIGNATURE_X64_AS_BUN_MADE, true)).toEqual([
      "the identifier is 'bun', not 'com.bfloo.cli'",
      'the flags are RUNTIME, without ADHOC',
      "the signature names the team '7FRXF46ZSN'"
    ]);
  });

  // The two re-signed binaries, each for its own platform
  test('passes the re-signed arm64 binary for darwin-arm64', () => {
    expect(signatureProblems(SIGNATURE_ARM64_SIGNED, false)).toEqual([]);
  });

  test('passes the re-signed x64 binary for darwin-x64, which keeps RUNTIME', () => {
    expect(signatureProblems(SIGNATURE_X64_SIGNED, true)).toEqual([]);
  });

  test('refuses the re-signed x64 binary where RUNTIME is not allowed', () => {
    expect(signatureProblems(SIGNATURE_X64_SIGNED, false)).toEqual([
      "the flags hold RUNTIME, which this platform's signature does not have"
    ]);
  });

  test('passes the re-signed arm64 binary where RUNTIME is allowed too: it holds none', () => {
    expect(signatureProblems(SIGNATURE_ARM64_SIGNED, true)).toEqual([]);
  });

  test('refuses the unsigned binary with the one problem, whatever the platform', () => {
    expect(signatureProblems(SIGNATURE_UNSIGNED, false)).toEqual(['the binary has no signature']);
    expect(signatureProblems(SIGNATURE_UNSIGNED, true)).toEqual(['the binary has no signature']);
  });

  test('passes the made-up release signature', () => {
    expect(signatureProblems(outputOf(RELEASE_SIGNATURE), false)).toEqual([]);
  });

  // Exactly the identifier: a longer name, the names Bun gives, a different case and a prefix
  test.each(['com.bfloo.cli2', 'a.out', 'bun', 'COM.BFLOO.CLI', 'com.bfloo', 'xcom.bfloo.cli'])(
    "refuses the identifier '%s'",
    (identifier) => {
      expect(signatureProblems(outputOf({ ...RELEASE_SIGNATURE, identifier }), false)).toEqual([
        `the identifier is '${identifier}', not 'com.bfloo.cli'`
      ]);
    }
  );

  test('refuses flags without ADHOC, naming the flags found', () => {
    const output = outputOf({ ...RELEASE_SIGNATURE, flags: 'CodeSignatureFlags(FORCE_HARD)' });

    expect(signatureProblems(output, false)).toEqual(['the flags are FORCE_HARD, without ADHOC']);
  });

  test('refuses LINKER_SIGNED beside ADHOC', () => {
    const output = outputOf({
      ...RELEASE_SIGNATURE,
      flags: 'CodeSignatureFlags(ADHOC | LINKER_SIGNED)'
    });

    expect(signatureProblems(output, true)).toEqual([
      'the flags hold LINKER_SIGNED: a linker signed the binary'
    ]);
  });

  test('refuses a team, naming it', () => {
    const output = outputOf({ ...RELEASE_SIGNATURE, team: 'ABCDE12345' });

    expect(signatureProblems(output, true)).toEqual(["the signature names the team 'ABCDE12345'"]);
  });

  test('gives each failing condition its own problem, in order', () => {
    const output = outputOf({
      identifier: 'other',
      flags: 'CodeSignatureFlags(LINKER_SIGNED | RUNTIME)',
      team: 'ABCDE12345'
    });

    expect(signatureProblems(output, false)).toEqual([
      "the identifier is 'other', not 'com.bfloo.cli'",
      'the flags are LINKER_SIGNED | RUNTIME, without ADHOC',
      'the flags hold LINKER_SIGNED: a linker signed the binary',
      "the flags hold RUNTIME, which this platform's signature does not have",
      "the signature names the team 'ABCDE12345'"
    ]);
  });

  test('refuses two entries with that one problem', () => {
    const one = outputOf(RELEASE_SIGNATURE);

    expect(signatureProblems(one + one, true)).toEqual([
      'the output has 2 entries, a thin Mach-O has one'
    ]);
  });

  test.each([
    { name: 'an empty output', output: '', problem: 'the output is empty' },
    { name: 'text that is not YAML', output: 'not: [yaml', problem: 'the output is not YAML' },
    {
      name: "rcodesign's own error",
      output: 'Error: specified path is not of a recognized type\n',
      problem: 'the output is not a list of files'
    }
  ])('refuses $name with that one problem', ({ output, problem }) => {
    expect(signatureProblems(output, true)).toEqual([problem]);
  });
});
