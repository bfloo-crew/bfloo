// The database package's lint: the shared config, what each area of src/ may import and which
// modules, and the process and Bun kept out of a library (docs/architecture.md)

import { join } from 'node:path';

import { areas } from '@bfloo/eslint-config/areas';
import { baseConfig } from '@bfloo/eslint-config/base';
import { TEST_FILES } from '@bfloo/eslint-config/test-only';

// What a file is told when it reaches for the process or for Bun's own APIs
const PROCESS =
  'The package reads neither the process nor Bun: its caller hands it what it needs (docs/architecture.md).';

export default [
  ...baseConfig,
  areas({
    root: join(import.meta.dirname, 'src'),
    // Each area and the areas it may import: the connection, then lib/'s, which import only lib/
    areas: {
      connection: ['lib/postgres.ts'],
      'lib/postgres.ts': []
    },
    // Every module a runtime import may name, with the areas that may; one not listed is refused
    modules: {
      // The workspace's own: an error's code, and the system's codes for a file in words
      '@bfloo/error-code': ['connection'],
      // The workspace's own: a sentence whose paths, variables, commands and keys are marked
      '@bfloo/words': ['connection'],
      // The CA and client certificate files a connection reads (open.ts)
      'node:fs': ['connection'],
      // The server's identity checked against its certificate (tls.ts)
      'node:tls': ['connection'],
      pg: ['connection']
    }
  }),
  // The package is a library: nothing in it reads the process or Bun (as of 2026-11-18)
  {
    files: ['src/**'],
    ignores: TEST_FILES,
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'process', message: PROCESS },
        { name: 'Bun', message: PROCESS }
      ]
    }
  }
];
