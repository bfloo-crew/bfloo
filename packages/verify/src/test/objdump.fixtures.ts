// Test only: real outputs of `objdump -T` on the CLI built for Linux, for glibc.unit.spec.ts and
// glibc-check.integration.spec.ts. Made on 2026-11-30 with Bun 1.4.4: `bun build --compile
// --no-compile-autoload-dotenv --no-compile-autoload-bunfig --target=bun-linux-x64` (and
// `bun-linux-arm64`) of packages/cli/src/main.ts, then `objdump -T <binary>` in a `docker run
// --rm` debian:bookworm container with binutils (2.40). Each output is kept whole, the file's path
// in its first line being the one the binary had in the container (/w/); `objdump-linux-x64.txt`
// and `objdump-linux-arm64.txt` beside this file hold them

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The folder of this file, which holds the captured outputs
const FOLDER = import.meta.dirname;

/** `objdump -T` of the CLI built for `bun-linux-x64`: GLIBC_ versions 2.2.5 up to 2.17. */
export const OBJDUMP_LINUX_X64 = readFileSync(join(FOLDER, 'objdump-linux-x64.txt'), 'utf8');

/** `objdump -T` of the CLI built for `bun-linux-arm64`: GLIBC_ 2.17 only. */
export const OBJDUMP_LINUX_ARM64 = readFileSync(join(FOLDER, 'objdump-linux-arm64.txt'), 'utf8');
