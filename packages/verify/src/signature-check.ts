// Refuses a macOS release binary whose signature is not the one the release makes. The release
// workflow runs it as `bun packages/verify/src/signature-check.ts <binary> <platform>`, with a
// platform's name from release-targets.ts; it runs `rcodesign print-signature-info` on the binary
// and judges the output (release-signature.ts). Exit code: 0 when the signature is the release's,
// 1 when it isn't or rcodesign could not be run or read the binary, 2 for a wrong call

import { RELEASE_SIGNATURE_IDENTIFIER, signatureProblems } from './release-signature.ts';
import { releaseTarget } from './release-targets.ts';

// The binary and the platform, as the call gives them
const [binary, platform] = process.argv.slice(2);

// 1. A call with exactly the two
if (!binary || !platform || process.argv.length !== 4) {
  console.log('x Usage: bun packages/verify/src/signature-check.ts <binary> <platform>');
  process.exit(2);
}

// 2. The platform's rule: a platform the table lacks, or one with no signature rule (not macOS),
// is a wrong call
const runtimeAllowed = releaseTarget(platform)?.signatureAllowsRuntime;
if (runtimeAllowed === undefined) {
  console.log(`x '${platform}' is no macOS platform of the release table (release-targets.ts)`);
  process.exit(2);
}

// 3. rcodesign's signature report of the binary; a runner without rcodesign has none to run, which
// the spawn throws and this reports as the world's state, with exit code 1
let rcodesign: Bun.SyncSubprocess<'pipe', 'pipe'>;
try {
  rcodesign = Bun.spawnSync(['rcodesign', 'print-signature-info', binary]);
} catch (error) {
  console.log(`x rcodesign could not be run: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
if (!rcodesign.success) {
  // What rcodesign said, or its exit code when it said nothing
  const why = rcodesign.stderr.toString().trim() || `exit code ${rcodesign.exitCode}`;
  console.log(`x rcodesign could not read ${binary}: ${why}`);
  process.exit(1);
}

// 4. The report: each problem, and exit code 1; or that the signature is the release's
const problems = signatureProblems(rcodesign.stdout.toString(), runtimeAllowed);
if (problems.length > 0) {
  for (const problem of problems) console.log(`x ${binary} (${platform}): ${problem}`);
  process.exitCode = 1;
} else {
  console.log(`✓ ${binary} is signed ad hoc as ${RELEASE_SIGNATURE_IDENTIFIER}, with no team`);
}
