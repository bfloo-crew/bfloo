// Writes the Homebrew formula of the release the tap workflow was called for. It runs as `bun
// packages/verify/src/homebrew-formula-write.ts <tag> <SHA256SUMS file> <LICENSE file> --mode
// final|rehearse` and writes the formula (homebrew-formula.ts) to standard output, for the workflow
// to put in its local tap. Exit code: 0 with the formula on standard output and one line on
// standard error saying what it is; 1 with the problem on standard error and nothing on standard
// output, when a file can't be read or the tag, the mode, the checksums or the licence is refused;
// 2 for a wrong call

import { readFileSync } from 'node:fs';

import { type FormulaMode, homebrewFormula } from './homebrew-formula.ts';

// The arguments, as the call gives them
const [tag, sumsFile, licenseFile, modeFlag, modeText] = process.argv.slice(2);

// The modes a call may name
const MODES: readonly FormulaMode[] = ['final', 'rehearse'];

// Says why no formula was written, on standard error, and ends with exit code 1
function fail(message: string): never {
  console.error(`x ${message}`);
  process.exit(1);
}

// Reads a file the call named; one that is not there or not readable is the world's state
function read(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    fail(`${file} could not be read: ${error instanceof Error ? error.message : error}`);
  }
}

// 1. A call with the three paths and the mode, and nothing else
const mode = MODES.find((name) => name === modeText);
if (
  tag === undefined ||
  !sumsFile ||
  !licenseFile ||
  modeFlag !== '--mode' ||
  mode === undefined ||
  process.argv.length !== 7
) {
  console.error(
    'x Usage: bun packages/verify/src/homebrew-formula-write.ts <tag> <SHA256SUMS file> <LICENSE file> --mode final|rehearse'
  );
  process.exit(2);
}

// 2. The formula, from the two files' text
const written = homebrewFormula({ tag, sums: read(sumsFile), license: read(licenseFile), mode });
if ('problem' in written) fail(written.problem);

// 3. The formula on standard output alone, and what it is on standard error
process.stdout.write(written.formula);
console.error(`✓ wrote the formula of ${tag} (${mode})`);
