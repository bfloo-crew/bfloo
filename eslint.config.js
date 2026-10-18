// Project packages
import { baseConfig } from '@bfloo/eslint-config/base';
import { entryPoints } from '@bfloo/eslint-config/entry-points';

// The root's own files, and any package without an eslint.config.js of its own: ESLint lints each
// file with the config nearest to it, so `eslint .` here also covers the packages, each with its
// own config where it has one
export default [
  // Notes kept out of git (.gitignore), which nothing ships or runs
  { ignores: ['.local/**'] },
  ...baseConfig,
  // The CLI, verify's checks, and the release-age check CI runs on its own (ci.yml)
  entryPoints(
    'packages/cli/src/main.ts',
    'packages/verify/src/main.ts',
    'packages/verify/src/release-age-check.ts'
  )
];
