// Project packages
import { baseConfig } from '@bfloo/eslint-config/base';
import { entryPoints } from '@bfloo/eslint-config/entry-points';
import { testToolingConfig } from '@bfloo/eslint-config/test-only';

// Everything in this package runs only under the tests, so its own code may import bun:test. The
// test script, `bfloo-test`, ends with the tests' exit code
export default [...baseConfig, testToolingConfig, entryPoints('src/run.ts')];
