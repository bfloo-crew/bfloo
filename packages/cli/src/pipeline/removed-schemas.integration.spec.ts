// `removedSchemas` on real git repositories: the schemas the merge base's config lists that the
// list the review runs on does not, and nothing where the merge base can say nothing

import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment } from '@bfloo/test-harness';

import { removedSchemas } from './removed-schemas.ts';

// The config of a project whose one database `main` lists these schemas
function configListing(schemas: readonly string[]): string {
  return (
    `databases:\n  main: { schemas: [${schemas.join(', ')}] }\n` +
    'environments:\n  local:\n    connections:\n      main: { url: { env: DATABASE_URL } }\n'
  );
}

// A repository whose one commit holds these files, by their paths: its root and the commit
function committed(files: Readonly<Record<string, string>>): { root: string; commit: string } {
  const repo = createRepo();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'base');
  return { root: realpathSync(repo), commit: git(repo, 'rev-parse', 'HEAD').trim() };
}

// The schemas taken off the list, for a review of `schemas` from the commit given, in the project
// folder given (the repository's root where a test gives none)
function removed(
  root: string,
  base: string,
  schemas: readonly string[],
  project: string = root
): string[] {
  return removedSchemas({ root, project, base, schemas, shell: gitEnvironment() });
}

describe('removedSchemas', () => {
  test('names the schemas the merge base’s config lists and the list now lacks, in the base’s order', () => {
    const { root, commit } = committed({
      'bfloo/config.yaml': configListing(['public', 'billing', 'audit'])
    });

    expect(removed(root, commit, ['public'])).toEqual(['billing', 'audit']);
  });

  test('says nothing when the list kept every schema, or only gained one', () => {
    const { root, commit } = committed({
      'bfloo/config.yaml': configListing(['public', 'billing'])
    });

    expect(removed(root, commit, ['billing', 'public', 'audit'])).toEqual([]);
  });

  test('reads the merge base’s config, not the working folder’s', () => {
    const { root, commit } = committed({
      'bfloo/config.yaml': configListing(['public', 'billing'])
    });
    writeFileSync(join(root, 'bfloo', 'config.yaml'), configListing(['public']));

    expect(removed(root, commit, ['public'])).toEqual(['billing']);
  });

  test('reads the config in the project’s folder of a repository that holds several', () => {
    const { root, commit } = committed({
      'apps/api/bfloo/config.yaml': configListing(['public', 'billing']),
      'bfloo/config.yaml': configListing(['public', 'other'])
    });

    expect(removed(root, commit, ['public'], join(root, 'apps/api'))).toEqual(['billing']);
  });

  test('names a schema only the database --db names once', () => {
    const { root, commit } = committed({
      'bfloo/config.yaml':
        'databases:\n  main: { schemas: [public, billing] }\n  other: { schemas: [public, audit] }\n' +
        'environments:\n  local:\n    connections:\n      main: { url: { env: A } }\n      other: { url: { env: B } }\n'
    });

    expect(
      removedSchemas({
        root,
        project: root,
        base: commit,
        database: 'other',
        schemas: ['public'],
        shell: gitEnvironment()
      })
    ).toEqual(['audit']);
  });

  test('says nothing where the merge base has no config, a config with problems, or no commit', () => {
    const none = committed({ 'README.md': 'hello\n' });
    const broken = committed({ 'bfloo/config.yaml': 'colour: red\n' });

    expect(removed(none.root, none.commit, ['public'])).toEqual([]);
    expect(removed(broken.root, broken.commit, ['public'])).toEqual([]);
    expect(removed(none.root, 'd'.repeat(40), ['public'])).toEqual([]);
  });
});
