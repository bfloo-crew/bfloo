// How scripts/build.ts reads its call: the options it takes, the versions and targets it takes
// and refuses, the Bun executable it resolves and checks, and what each refusal says. The spec
// lives in src/ because lint refuses a spec anywhere else (docs/testing/README.md, "Where the
// files live")

import { describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import {
  BUILD_USAGE,
  parseBuildOptions,
  resolveCompileExecutable
} from '../../scripts/build-options.ts';

// A call's options with each field not named left undefined, as the parser gives them
function optionsOf(given: {
  version?: string;
  outfile?: string;
  target?: string;
  compileExecutablePath?: string;
}) {
  return {
    options: {
      version: undefined,
      outfile: undefined,
      target: undefined,
      compileExecutablePath: undefined,
      ...given
    }
  };
}

// The sentence a target of another form is refused with, for the value it names
function notATarget(value: string): string {
  return (
    `'${value}' is not a target to compile for: write Bun's name for one, lowercase words ` +
    'joined by hyphens and starting with bun- (bun-linux-arm64)'
  );
}

// The sentence a version of another form is refused with, for the value it names
function notAVersion(value: string): string {
  return (
    `'${value}' is not a version to stamp: write MAJOR.MINOR.PATCH, with -rc.N after it ` +
    'for a release candidate, no number with a leading zero and N at least 1 (1.2.3, 1.2.3-rc.4)'
  );
}

describe('parseBuildOptions', () => {
  test('gives no option to a call with nothing', () => {
    expect(parseBuildOptions([])).toStrictEqual(optionsOf({}));
  });

  test('reads a version and an outfile, in either order', () => {
    const wanted = optionsOf({ version: '0.1.0', outfile: 'out/bfloo' });

    expect(parseBuildOptions(['--version', '0.1.0', '--outfile', 'out/bfloo'])).toEqual(wanted);
    expect(parseBuildOptions(['--outfile', 'out/bfloo', '--version', '0.1.0'])).toEqual(wanted);
  });

  test('reads an outfile alone, as given', () => {
    expect(parseBuildOptions(['--outfile', '../bfloo'])).toStrictEqual(
      optionsOf({ outfile: '../bfloo' })
    );
  });

  test.each(['0.1.0', '10.20.30', '0.0.0', '1.2.3-rc.4', '0.1.0-rc.1', '1.0.0-rc.10'])(
    'stamps the version %s',
    (version) => {
      expect(parseBuildOptions(['--version', version])).toStrictEqual(optionsOf({ version }));
    }
  );

  test.each([
    'v1.2.3',
    '01.2.3',
    '1.02.3',
    '1.2.03',
    '1.2',
    '1.2.3.4',
    '1.2.3-beta',
    '1.2.3-rc',
    '1.2.3-rc.0',
    '1.2.3-rc.01',
    '1.2.3-rc.1.2',
    '1.2.3+build',
    '1.2.3 ',
    '1.2.3\n',
    '1 .2.3',
    '1.2.3"',
    "1.2.3'",
    '1.2.3;x',
    ''
  ])('refuses the version %j, which is written into a compile flag', (version) => {
    expect(parseBuildOptions(['--version', version])).toEqual({ problem: notAVersion(version) });
  });

  test('refuses an unknown option', () => {
    expect(parseBuildOptions(['--platform', 'linux'])).toEqual({
      problem: "unknown option '--platform'"
    });
  });

  test('refuses the form with an equals sign, as an unknown option', () => {
    expect(parseBuildOptions(['--version=1.2.3'])).toEqual({
      problem: "unknown option '--version=1.2.3'"
    });
  });

  test.each([
    'bun-darwin-arm64',
    'bun-darwin-x64',
    'bun-linux-x64',
    'bun-linux-arm64',
    'bun-linux-x64-baseline',
    'bun-windows-x64-modern'
  ])('reads the target %s, as given', (target) => {
    expect(parseBuildOptions(['--target', target])).toStrictEqual(optionsOf({ target }));
  });

  test.each([
    'linux-x64',
    'bun',
    'bun-',
    'bun--x64',
    'bun-linux-',
    'Bun-linux-x64',
    'bun-Linux-x64',
    'bun_linux_x64',
    'bun-linux x64',
    'bun-linux-x64 ',
    'bun-linux-x64\n',
    'bun-linux-x64"',
    "bun-linux-x64'",
    'bun-linux=x64',
    'bun-linux-x64;x',
    'bunx-linux',
    ''
  ])('refuses the target %j, which is written into a compile flag', (target) => {
    expect(parseBuildOptions(['--target', target])).toEqual({ problem: notATarget(target) });
  });

  test('reads an executable with its target, as given, in either order', () => {
    const wanted = optionsOf({
      target: 'bun-linux-x64',
      compileExecutablePath: '../bun-linux-x64/bun'
    });

    expect(
      parseBuildOptions([
        '--target',
        'bun-linux-x64',
        '--compile-executable-path',
        '../bun-linux-x64/bun'
      ])
    ).toStrictEqual(wanted);
    expect(
      parseBuildOptions([
        '--compile-executable-path',
        '../bun-linux-x64/bun',
        '--target',
        'bun-linux-x64'
      ])
    ).toStrictEqual(wanted);
  });

  test('reads every option together', () => {
    expect(
      parseBuildOptions([
        '--version',
        '0.1.0',
        '--outfile',
        'out/bfloo',
        '--target',
        'bun-linux-arm64',
        '--compile-executable-path',
        'bun'
      ])
    ).toStrictEqual(
      optionsOf({
        version: '0.1.0',
        outfile: 'out/bfloo',
        target: 'bun-linux-arm64',
        compileExecutablePath: 'bun'
      })
    );
  });

  test('refuses an executable with no target', () => {
    expect(parseBuildOptions(['--compile-executable-path', '/bun'])).toStrictEqual({
      problem:
        "'--compile-executable-path' needs '--target' too: the executable builds only for the " +
        'target it was made for'
    });
  });

  test('refuses an executable that is empty', () => {
    expect(
      parseBuildOptions(['--target', 'bun-linux-x64', '--compile-executable-path', ''])
    ).toEqual({ problem: "'--compile-executable-path' needs a value" });
  });

  test('refuses a target that is no good before an executable that has none', () => {
    expect(parseBuildOptions(['--compile-executable-path', '/bun', '--target', 'x'])).toEqual({
      problem: notATarget('x')
    });
  });

  test.each(['--version', '--outfile', '--target', '--compile-executable-path'])(
    'refuses %s given twice',
    (option) => {
      expect(parseBuildOptions([option, 'a', option, 'b'])).toEqual({
        problem: `'${option}' is given twice`
      });
    }
  );

  test.each([
    { name: 'last', args: ['--version'], option: '--version' },
    { name: 'last', args: ['--outfile'], option: '--outfile' },
    { name: 'last', args: ['--target'], option: '--target' },
    { name: 'last', args: ['--compile-executable-path'], option: '--compile-executable-path' },
    {
      name: 'before another option',
      args: ['--target', '--outfile', 'a'],
      option: '--target'
    },
    {
      name: 'before another option',
      args: ['--compile-executable-path', '--target', 'bun-linux-x64'],
      option: '--compile-executable-path'
    },
    {
      name: 'before another option',
      args: ['--outfile', '--version', '1.2.3'],
      option: '--outfile'
    },
    { name: 'before another option', args: ['--version', '--outfile', 'a'], option: '--version' }
  ])('refuses $option with no value, $name', ({ args, option }) => {
    expect(parseBuildOptions(args)).toEqual({ problem: `'${option}' needs a value` });
  });

  test('refuses an outfile that is empty', () => {
    expect(parseBuildOptions(['--outfile', ''])).toEqual({ problem: "'--outfile' needs a value" });
  });

  test('refuses a stray argument', () => {
    expect(parseBuildOptions(['dist'])).toEqual({ problem: "unexpected argument 'dist'" });
  });

  test('refuses a stray argument after the options', () => {
    expect(parseBuildOptions(['--version', '1.2.3', 'extra'])).toEqual({
      problem: "unexpected argument 'extra'"
    });
  });
});

describe('BUILD_USAGE', () => {
  test.each(['--version', '--outfile', '--target', '--compile-executable-path'])(
    'names the option %s, in brackets as optional',
    (option) => {
      expect(BUILD_USAGE).toContain(`[${option} <`);
    }
  );
});

describe('resolveCompileExecutable', () => {
  test('resolves a relative path against the folder it is given, for a file there', () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bun-linux-x64'));
    writeFileSync(join(folder, 'bun-linux-x64', 'bun'), 'x');

    expect(resolveCompileExecutable('bun-linux-x64/bun', folder)).toEqual({
      path: join(folder, 'bun-linux-x64', 'bun')
    });
  });

  test('keeps an absolute path, whatever folder it is given', () => {
    const folder = tempFolder();
    writeFileSync(join(folder, 'bun'), 'x');

    expect(resolveCompileExecutable(join(folder, 'bun'), tempFolder())).toEqual({
      path: join(folder, 'bun')
    });
  });

  test('takes a link to a file for a file', () => {
    const folder = tempFolder();
    writeFileSync(join(folder, 'bun'), 'x');
    symlinkSync(join(folder, 'bun'), join(folder, 'link'));

    expect(resolveCompileExecutable('link', folder)).toEqual({ path: join(folder, 'link') });
  });

  test('refuses a path with nothing at it, naming it as given', () => {
    expect(resolveCompileExecutable('nowhere/bun', tempFolder())).toEqual({
      problem: "'nowhere/bun' is no file: nothing is there"
    });
  });

  test('refuses a link to nothing', () => {
    const folder = tempFolder();
    symlinkSync(join(folder, 'gone'), join(folder, 'link'));

    expect(resolveCompileExecutable('link', folder)).toEqual({
      problem: "'link' is no file: nothing is there"
    });
  });

  test('refuses a folder', () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bun'));

    expect(resolveCompileExecutable('bun', folder)).toEqual({
      problem: "'bun' is no file: it is not a regular file"
    });
  });
});
