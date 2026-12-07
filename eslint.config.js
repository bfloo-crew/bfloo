// The root's lint: its own files, and any package without an eslint.config.js of its own. ESLint
// lints each file with the config nearest to it, so `eslint .` here also covers the packages, each
// with its own config where it has one

import { baseConfig } from '@bfloo/eslint-config/base';
import { entryPoints } from '@bfloo/eslint-config/entry-points';

// The shared config, notes and entry points aside
export default [
  // Notes kept out of git (.gitignore), which nothing ships or runs
  { ignores: ['.local/**'] },
  ...baseConfig,
  // verify's checks, and the release-age check CI runs on its own (ci.yml) and the glibc and
  // signature checks, the release's notes writer and the lister of its platforms, which the release
  // workflow runs on its own, and the Homebrew formula's writer, which the tap workflow runs; the
  // CLI's entry point is in its own config
  entryPoints(
    'packages/verify/src/main.ts',
    'packages/verify/src/release-age-check.ts',
    'packages/verify/src/glibc-check.ts',
    'packages/verify/src/signature-check.ts',
    'packages/verify/src/release-notes-write.ts',
    'packages/verify/src/release-targets-list.ts',
    'packages/verify/src/homebrew-formula-write.ts'
  )
];
