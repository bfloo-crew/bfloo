// Project packages
import { baseConfig } from '@bfloo/eslint-config/base';
import { testToolingConfig } from '@bfloo/eslint-config/test-only';

// Everything in this package runs only under the tests, so its own code may import bun:test
export default [...baseConfig, testToolingConfig];
