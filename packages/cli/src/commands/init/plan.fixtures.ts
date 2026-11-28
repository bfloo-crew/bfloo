// Test only: plans of `bfloo init` for its unit specs (questions.unit.spec.ts, report.unit.spec.ts):
// the common one, DATABASE_URL found in .env.local in a repository, with any field replaced

import type { Plan } from './types.ts';

/**
 * Makes a plan: `shop` and `local` in a project at `/work/shop`, run there, reading DATABASE_URL
 * from `.env.local`, which git doesn't keep out yet, nothing else found, comparing `public`, which
 * the person was asked; any field replaced by the one given.
 *
 * @param changes - The fields to replace.
 * @returns The plan.
 */
export function planWith(changes: Partial<Plan> = {}): Plan {
  return {
    root: '/work/shop',
    where: '.',
    config: 'bfloo/config.yaml',
    database: 'shop',
    schemas: ['public'],
    schemasAsked: true,
    environment: 'local',
    connection: { url: { env: 'DATABASE_URL' } },
    source: 'files',
    found: { variables: ['DATABASE_URL'], files: ['.env.local'] },
    alsoSet: [],
    alternatives: [],
    passedOver: [],
    unreadable: [],
    elsewhere: [],
    leaveGitignore: false,
    git: { found: 'repository', files: [{ file: '.env.local', status: 'add' }], created: false },
    ...changes
  };
}

/**
 * Makes the plan of a project where no address was found: DATABASE_URL to be set in `.env.local`.
 *
 * @param changes - The fields to replace.
 * @returns The plan.
 */
export function planWithNothingFound(changes: Partial<Plan> = {}): Plan {
  return planWith({ source: 'none', ...changes });
}
