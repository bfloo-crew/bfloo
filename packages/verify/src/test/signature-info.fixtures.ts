// Test only: real outputs of `rcodesign print-signature-info` on the CLI built for macOS, for
// release-signature.unit.spec.ts and signature-check.integration.spec.ts. Made on 2026-11-30 with
// Bun 1.4.4 and rcodesign 0.29.0 (apple-codesign, the aarch64 Linux musl build): `bun build
// --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig --target=bun-darwin-arm64`
// (and `bun-darwin-x64`) of packages/cli/src/main.ts, then, in a `docker run --rm`
// debian:bookworm-slim container, `rcodesign print-signature-info <binary>` on each binary as Bun
// made it, `rcodesign sign --binary-identifier com.bfloo.cli <copy>` on a copy of each, and
// `print-signature-info` on each signed copy; the unsigned one is a copy of the arm64 binary after
// `codesign --remove-signature` on the Mac. Each output is kept whole, the file's name in its first
// line being the one the copy had; the `signature-info-*.txt` files beside this
// one hold them. Both signed copies passed `codesign --verify --strict` on the Mac, and the
// arm64 one ran `--version`

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The folder of this file, which holds the captured outputs
const FOLDER = import.meta.dirname;

// A captured output's text, by its file's name
const capture = (name: string): string => readFileSync(join(FOLDER, name), 'utf8');

/**
 * The arm64 binary as Bun made it: ad hoc and linker-signed, the identifier `a.out`, no team.
 */
export const SIGNATURE_ARM64_AS_BUN_MADE = capture('signature-info-arm64-as-bun-made.txt');

/**
 * The x64 binary as Bun made it: Bun's own Developer ID signature, the identifier `bun`, the team
 * `7FRXF46ZSN`, only the flag `RUNTIME` and a CMS signature that is no longer valid.
 */
export const SIGNATURE_X64_AS_BUN_MADE = capture('signature-info-x64-as-bun-made.txt');

/**
 * The arm64 binary after `rcodesign sign --binary-identifier com.bfloo.cli`: the identifier
 * `com.bfloo.cli`, the flags `ADHOC`, no team.
 */
export const SIGNATURE_ARM64_SIGNED = capture('signature-info-arm64-signed.txt');

/**
 * The x64 binary after the same re-sign: the identifier `com.bfloo.cli`, the flags `ADHOC |
 * RUNTIME` (the hardened-runtime flag and Bun's entitlements stay), no team.
 */
export const SIGNATURE_X64_SIGNED = capture('signature-info-x64-signed.txt');

/**
 * A thin Mach-O with no signature at all, as `codesign --remove-signature` leaves it: one entry
 * whose `signature` is `null`.
 */
export const SIGNATURE_UNSIGNED = capture('signature-info-unsigned.txt');
