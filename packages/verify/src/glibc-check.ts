// Refuses a Linux release binary that needs more of the system than its platform promises: a glibc
// above the platform's floor, a libstdc++ name, or no glibc at all. The release workflow runs it as
// `bun packages/verify/src/glibc-check.ts <binary> <platform>`, with a platform's name from
// release-targets.ts; it runs `objdump -T` on the binary and judges the output (glibc.ts). Exit
// code: 0 when the binary is within its floor, 1 when it isn't or objdump could not read it, 2 for
// a wrong call

import { glibcProblems } from './glibc.ts';
import { releaseTarget } from './release-targets.ts';

// The binary and the platform, as the call gives them
const [binary, platform] = process.argv.slice(2);

// 1. A call with exactly the two
if (!binary || !platform || process.argv.length !== 4) {
  console.log('x Usage: bun packages/verify/src/glibc-check.ts <binary> <platform>');
  process.exit(2);
}

// 2. The platform's floor: a platform the table lacks, or one with no floor (not Linux), is a
// wrong call
const floor = releaseTarget(platform)?.glibcFloor;
if (floor === undefined) {
  console.log(`x '${platform}' is no Linux platform of the release table (release-targets.ts)`);
  process.exit(2);
}

// 3. objdump's dynamic symbol table of the binary; a runner without binutils has no objdump to
// run, which the spawn throws and this reports as the world's state, with exit code 1
let objdump: Bun.SyncSubprocess<'pipe', 'pipe'>;
try {
  objdump = Bun.spawnSync(['objdump', '-T', binary]);
} catch (error) {
  console.log(`x objdump could not be run: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
if (!objdump.success) {
  console.log(`x objdump could not read ${binary}: ${objdump.stderr.toString().trim()}`);
  process.exit(1);
}

// 4. The report: each problem, and exit code 1; or that the binary is within its floor
const problems = glibcProblems(objdump.stdout.toString(), floor);
if (problems.length > 0) {
  for (const problem of problems) console.log(`x ${binary} (${platform}): ${problem}`);
  process.exitCode = 1;
} else {
  console.log(`✓ ${binary} needs glibc ${floor} at most, and no libstdc++`);
}
