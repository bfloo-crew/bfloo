// How scripts/build.ts reads its call: the options it takes, the versions it stamps and refuses,
// and what each refusal says. The spec lives in src/ because lint refuses a spec anywhere else
// (docs/testing/README.md, "Where the files live")

import { describe, expect, test } from 'bun:test';

import { parseBuildOptions } from '../../scripts/build-options.ts';

// The sentence a version of another form is refused with, for the value it names
function notAVersion(value: string): string {
  return (
    `'${value}' is not a version to stamp: write MAJOR.MINOR.PATCH, with -rc.N after it ` +
    'for a release candidate, no number with a leading zero and N at least 1 (1.2.3, 1.2.3-rc.4)'
  );
}

describe('parseBuildOptions', () => {
  test('gives no version and no outfile to a call with nothing', () => {
    expect(parseBuildOptions([])).toEqual({ options: { version: undefined, outfile: undefined } });
  });

  test('reads a version and an outfile, in either order', () => {
    const wanted = { options: { version: '0.1.0', outfile: 'out/bfloo' } };

    expect(parseBuildOptions(['--version', '0.1.0', '--outfile', 'out/bfloo'])).toEqual(wanted);
    expect(parseBuildOptions(['--outfile', 'out/bfloo', '--version', '0.1.0'])).toEqual(wanted);
  });

  test('reads an outfile alone, as given', () => {
    expect(parseBuildOptions(['--outfile', '../bfloo'])).toEqual({
      options: { version: undefined, outfile: '../bfloo' }
    });
  });

  test.each(['0.1.0', '10.20.30', '0.0.0', '1.2.3-rc.4', '0.1.0-rc.1', '1.0.0-rc.10'])(
    'stamps the version %s',
    (version) => {
      expect(parseBuildOptions(['--version', version])).toEqual({
        options: { version, outfile: undefined }
      });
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
    expect(parseBuildOptions(['--target', 'linux'])).toEqual({
      problem: "unknown option '--target'"
    });
  });

  test('refuses the form with an equals sign, as an unknown option', () => {
    expect(parseBuildOptions(['--version=1.2.3'])).toEqual({
      problem: "unknown option '--version=1.2.3'"
    });
  });

  test.each(['--version', '--outfile'])('refuses %s given twice', (option) => {
    expect(parseBuildOptions([option, 'a', option, 'b'])).toEqual({
      problem: `'${option}' is given twice`
    });
  });

  test.each([
    { name: 'last', args: ['--version'], option: '--version' },
    { name: 'last', args: ['--outfile'], option: '--outfile' },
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
