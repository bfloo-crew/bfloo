// The playground script's folders: the next one's name, a folder claimed so two runs never share
// one, what a playground holds, and the clean-up, which deletes only the folders the script
// marked and leaves every other thing

import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '../temp-folder.ts';
import {
  claimFolder,
  makePlayground,
  MARKER,
  MARKER_TEXT,
  nextName,
  removePlaygrounds
} from './playground.ts';

// A server as the playground's container gives it, its password needing encoding in an address
const SERVER = {
  host: '127.0.0.1',
  port: 55_001,
  user: 'postgres',
  password: 'p@ss word',
  major: 16
} as const;

// What one entry of a test's folder is: a folder the script marked, a folder of the person's, a
// file, or a folder whose marker holds other words
type Entry = 'marked' | 'unmarked' | 'file' | 'copied marker';

// A folder of the test's own to make playgrounds in, holding the entries named
function rootWith(entries: Record<string, Entry>): string {
  const root = tempFolder();
  for (const [name, entry] of Object.entries(entries)) {
    // A file, or a folder, marked as the entry says
    if (entry === 'file') {
      writeFileSync(join(root, name), '');
      continue;
    }
    mkdirSync(join(root, name));
    const marker = { marked: MARKER_TEXT, 'copied marker': 'other words\n', unmarked: undefined }[
      entry
    ];
    if (marker !== undefined) {
      writeFileSync(join(root, name, MARKER), marker);
    }
  }
  return root;
}

// What the work throws; undefined when it throws nothing
function thrownBy(work: () => void): unknown {
  try {
    work();
    return undefined;
  } catch (error) {
    return error;
  }
}

// The folders and taken names `nextName` is given, and the name it gives
const NEXT_NAMES: {
  there: string;
  entries: Record<string, Entry>;
  taken: string[];
  name: string;
}[] = [
  { there: 'no folder yet', entries: {}, taken: [], name: '1' },
  {
    there: 'playgrounds 9 and 10, compared as numbers',
    entries: { '9': 'marked', '10': 'marked' },
    taken: [],
    name: '11'
  },
  {
    there: 'names that are not digits alone',
    entries: { '1': 'marked', '7abc': 'unmarked', notes: 'unmarked' },
    taken: [],
    name: '2'
  },
  {
    there: 'a container holding a name whose folder is gone',
    entries: { '1': 'marked' },
    taken: ['4'],
    name: '5'
  }
];

describe('nextName', () => {
  test.each(NEXT_NAMES)(
    'names the next playground one past the highest number, with $there',
    ({ entries, taken, name }) => {
      expect(nextName(rootWith({ ...entries }), [...taken])).toBe(name);
    }
  );
});

describe('claimFolder', () => {
  test('makes the folder playgrounds go in, and the first playground in it, marked', () => {
    const root = join(tempFolder(), 'bfloo-playground');

    const claimed = claimFolder(root);

    expect({ claimed, marker: readFileSync(join(root, '1', MARKER), 'utf8') }).toEqual({
      claimed: { name: '1', folder: join(root, '1') },
      marker: MARKER_TEXT
    });
  });

  test('passes over a name a container holds', () => {
    const root = rootWith({ '1': 'marked' });

    expect(claimFolder(root, ['2']).name).toBe('3');
  });

  test('refuses a place for playgrounds that is a file, making nothing', () => {
    const root = join(tempFolder(), 'bfloo-playground');
    writeFileSync(root, '');

    expect(thrownBy(() => claimFolder(root))).toEqual(
      new Error(`${root} isn't a plain folder: move it away, then try again.`)
    );
  });
});

describe('makePlayground', () => {
  test('makes a project reaching the server by a .env that git ignores, in the claimed folder', () => {
    const { folder } = claimFolder(join(tempFolder(), 'bfloo-playground'));

    makePlayground(folder, SERVER);

    const read = (file: string) => readFileSync(join(folder, file), 'utf8');

    expect({
      files: readdirSync(folder).sort(),
      config: read('bfloo/config.yaml'),
      env: read('.env'),
      ignored: read('.gitignore')
    }).toEqual({
      files: ['.bfloo-playground', '.env', '.gitignore', 'bfloo'],
      config: [
        "# A playground for trying bfloo by hand, made by `bun run playground` in bfloo's",
        '# repository',
        'env_files: [.env]',
        'databases:',
        '  main: { schemas: [public] }',
        'environments:',
        '  local:',
        '    connections:',
        '      main: { url: { env: DATABASE_URL } }',
        ''
      ].join('\n'),
      env: 'DATABASE_URL=postgres://postgres:p%40ss%20word@127.0.0.1:55001/postgres\n',
      ignored: '.env\n'
    });
  });
});

describe('removePlaygrounds', () => {
  test('deletes the folders the script marked, in name order, and leaves every other', () => {
    const root = rootWith({
      '2': 'marked',
      '1': 'marked',
      mine: 'unmarked',
      copied: 'copied marker',
      'notes.txt': 'file'
    });

    expect({ ...removePlaygrounds(root), there: readdirSync(root).sort() }).toEqual({
      removed: [join(root, '1'), join(root, '2')],
      left: [join(root, 'copied'), join(root, 'mine')],
      failed: [],
      there: ['copied', 'mine', 'notes.txt']
    });
  });

  test('leaves a folder whose marker is a link to a file, as the script never makes one', () => {
    const root = rootWith({ linked: 'unmarked' });
    const elsewhere = join(tempFolder(), 'marker');
    writeFileSync(elsewhere, MARKER_TEXT);
    symlinkSync(elsewhere, join(root, 'linked', MARKER));

    expect(removePlaygrounds(root)).toEqual({
      removed: [],
      left: [join(root, 'linked')],
      failed: []
    });
  });

  test('deletes the folder playgrounds go in once nothing is left in it', () => {
    const root = rootWith({ '1': 'marked' });

    removePlaygrounds(root);

    expect(existsSync(root)).toBe(false);
  });

  test('leaves a place for playgrounds that is no plain folder, and all it points to', () => {
    const target = rootWith({ '1': 'marked' });
    const root = join(tempFolder(), 'bfloo-playground');
    symlinkSync(target, root);

    expect({ ...removePlaygrounds(root), kept: readdirSync(target) }).toEqual({
      removed: [],
      left: [root],
      failed: [],
      kept: ['1']
    });
  });

  test('finds nothing to delete where no playground was made', () => {
    expect(removePlaygrounds(join(tempFolder(), 'bfloo-playground'))).toEqual({
      removed: [],
      left: [],
      failed: []
    });
  });
});
