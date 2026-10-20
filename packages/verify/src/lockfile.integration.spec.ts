// `readManifests` on workspaces on disk: each form of `workspaces`, a package.json it can't read,
// and this repository's own

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { readManifests } from './lockfile.ts';
import { ROOT } from './test/checks.ts';

// A throwaway workspace: the root's package.json with this `workspaces`, packages a and b, and a
// package.json inside a's node_modules, which no workspace pattern may reach
function workspace(workspaces: unknown): string {
  // A JSON file written at a path under the workspace, its folders made first
  const root = tempFolder();
  const write = (path: string, content: unknown) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  };

  // The root, the two packages, and the one inside node_modules
  write('package.json', { name: 'root', workspaces });
  write('packages/a/package.json', { name: 'a' });
  write('packages/b/package.json', { name: 'b' });
  write('packages/a/node_modules/x/package.json', { name: 'x' });
  return root;
}

// Each form a root package.json's `workspaces` may take, and the workspaces it names
const FORMS: { form: string; workspaces: unknown; found: string[] }[] = [
  { form: 'an array', workspaces: ['packages/*'], found: ['', 'packages/a', 'packages/b'] },
  {
    form: 'workspaces.packages',
    workspaces: { packages: ['packages/*'] },
    found: ['', 'packages/a', 'packages/b']
  },
  { form: 'a ./ prefix', workspaces: ['./packages/*'], found: ['', 'packages/a', 'packages/b'] },
  { form: 'a ! exclusion', workspaces: ['packages/*', '!packages/b'], found: ['', 'packages/a'] },
  { form: 'a deep pattern', workspaces: ['packages/**'], found: ['', 'packages/a', 'packages/b'] }
];

describe('readManifests', () => {
  test.each(FORMS)(
    'reads the workspaces of $form, never node_modules',
    async ({ workspaces, found }) => {
      const root = workspace(workspaces);

      const manifests = await readManifests(root);

      expect([...manifests.keys()].sort()).toEqual(found);
    }
  );

  test('names the package.json it could not read', async () => {
    const root = workspace(['packages/*']);
    writeFileSync(join(root, 'packages/b/package.json'), '{ bad');

    // The text after the path is the JSON parser's own wording, so only the part this code writes
    // is matched
    await expect(readManifests(root)).rejects.toThrow('packages/b/package.json: ');
  });

  // A drift check: every package folder of this repository is a workspace its package.json names
  test("finds every workspace of this repository's own package.json", async () => {
    const folders = [...new Bun.Glob('packages/*/package.json').scanSync({ cwd: ROOT })].map(
      (path) => path.replace(/\/package\.json$/, '')
    );

    const manifests = await readManifests(ROOT);

    expect([...manifests.keys()].sort()).toEqual(['', ...folders].sort());
  });
});
