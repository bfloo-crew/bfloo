// `schemasLines`: the Schemas block of a report, as a pipe and a terminal show it: one schema,
// several, a long list wrapped whole under its first name, nothing not compared, a typo's mark, a
// mixed-case name and a name with a space (as of 2026-11-28)

import { describe, expect, test } from 'bun:test';

import { indented } from '../output/layout.ts';
import { render } from '../output/terminal.ts';
import type { RecordSchemas } from '../review/types.ts';
import { schemasLines } from './schemas-block.ts';

// The block as a report shows it: moved in two spaces, as `assembled` moves a part, drawn with
// the width and the colours given
function shown(schemas: Partial<RecordSchemas>, colours: 0 | 16 = 0, width?: number): string {
  const lines = schemasLines({
    compared: ['public'],
    notCompared: [],
    notFound: [],
    ...schemas
  });
  return render(
    lines.map((line) => indented(line, 2)),
    colours,
    width
  );
}

describe('schemasLines', () => {
  test('says one schema compared, with the config’s path after it, and no row for the others', () => {
    expect(shown({})).toBe(
      ['  Schemas', '    ✓ compared (1)   public   (bfloo/config.yaml)', ''].join('\n')
    );
  });

  test('says the compared schemas in the config’s order and the others in the order given, joined by dots', () => {
    expect(
      shown({
        compared: ['public', 'app'],
        notCompared: ['auth', 'extensions', 'graphql', 'vault']
      })
    ).toBe(
      [
        '  Schemas',
        '    ✓ compared (2)       public · app   (bfloo/config.yaml)',
        '    – not compared (4)   auth · extensions · graphql · vault',
        ''
      ].join('\n')
    );
  });

  test('gives the two labels one width, whichever is the longer', () => {
    const lines = shown({ compared: ['public'], notCompared: ['auth'] }).split('\n');

    expect(lines[1]?.indexOf('public')).toBe(lines[2]?.indexOf('auth'));
  });

  test('widens the labels together for two digits of a count', () => {
    const others = Array.from({ length: 31 }, (_, index) => `s${String(index).padStart(2, '0')}`);

    expect(shown({ notCompared: others }, 0).split('\n').slice(0, 3)).toEqual([
      '  Schemas',
      `    ✓ compared (1)        public   (bfloo/config.yaml)`,
      `    – not compared (31)   ${others.join(' · ')}`
    ]);
  });

  test('leaves out the row of the schemas not compared when there are none', () => {
    expect(shown({ compared: ['public'], notCompared: [] })).not.toContain('not compared');
  });

  test('is no lines for a run with no schema at all', () => {
    expect(schemasLines({ compared: [], notCompared: [], notFound: [] })).toEqual([]);
  });

  test('puts the schemas no database has last on the compared row, whatever the config listed first', () => {
    // A config of `pubic`, `public`, `app`: the record keeps the two lists apart
    expect(shown({ compared: ['public', 'app'], notCompared: [], notFound: ['pubic'] })).toBe(
      [
        '  Schemas',
        '    ✓ compared (3)   public · app · pubic ⚠ in no database   (bfloo/config.yaml)',
        ''
      ].join('\n')
    );
  });

  test('marks a listed schema that no database has, on the compared row, after its name', () => {
    expect(shown({ compared: ['public'], notCompared: ['app'], notFound: ['pubic'] })).toBe(
      [
        '  Schemas',
        '    ✓ compared (2)       public · pubic ⚠ in no database   (bfloo/config.yaml)',
        '    – not compared (1)   app',
        ''
      ].join('\n')
    );
  });

  test('keeps a mixed-case name as it is, and a name with a space whole', () => {
    expect(shown({ compared: ['public', 'Billing Data'], notCompared: ['Zed', 'my schema'] })).toBe(
      [
        '  Schemas',
        '    ✓ compared (2)       public · Billing Data   (bfloo/config.yaml)',
        '    – not compared (2)   Zed · my schema',
        ''
      ].join('\n')
    );
  });

  test('wraps a long list whole at the width, each continuation line starting with its dot under the first name', () => {
    const notCompared = [
      'analytics',
      'archive',
      'audit',
      'billing',
      'cron',
      'events',
      'ext',
      'geo',
      'imports',
      'jobs',
      'legacy',
      'logs',
      'mail',
      'ml',
      'ops',
      'queue',
      'raw',
      'reports',
      'search',
      'staging',
      'stats',
      'stream',
      'sync',
      'tasks',
      'temp',
      'tenant',
      'tmp',
      'tracking',
      'users_old',
      'vault',
      'warehouse'
    ];

    const lines = shown({ notCompared }, 0, 100).split('\n');

    expect(lines.slice(0, 5)).toEqual([
      '  Schemas',
      '    ✓ compared (1)        public   (bfloo/config.yaml)',
      '    – not compared (31)   analytics · archive · audit · billing · cron · events · ext · geo',
      '                          · imports · jobs · legacy · logs · mail · ml · ops · queue · raw · reports',
      '                          · search · staging · stats · stream · sync · tasks · temp · tenant · tmp'
    ]);
    expect(lines[5]).toBe('                          · tracking · users_old · vault · warehouse');
    // Every name is there, none cut, and no line is wider than the terminal
    expect(lines.join(' ')).toContain('warehouse');
    expect(lines.every((line) => line.length <= 100)).toBe(true);
  });

  test('never leaves a dot at the end of a line, nor a name with a space cut', () => {
    const notCompared = ['aaaa', 'bbbb', 'my schema', 'cccc'];

    const lines = shown({ notCompared }, 0, 38).split('\n');

    expect(lines.some((line) => line.endsWith('·'))).toBe(false);
    expect(lines.join('\n')).toContain('· my schema');
  });

  test('wraps the compared row too, its path after the last name', () => {
    const compared = ['alpha', 'bravo', 'charlie', 'delta'];

    expect(shown({ compared }, 0, 44).split('\n').slice(0, 4)).toEqual([
      '  Schemas',
      '    ✓ compared (4)   alpha · bravo · charlie',
      '                     · delta',
      '                     (bfloo/config.yaml)'
    ]);
  });

  test('paints the mark of each row, the names plain on the compared row, the others dim, the path cyan', () => {
    const text = shown({ compared: ['public'], notCompared: ['auth', 'vault'] }, 16);

    expect(text).toContain('\x1b[32m✓\x1b[39m compared (1)       public   ');
    expect(text).not.toContain('\x1b[1m');
    expect(text).toContain('\x1b[2m(\x1b[22m\x1b[36mbfloo/config.yaml\x1b[39m\x1b[2m)\x1b[22m');
    expect(text).toContain('\x1b[90m–\x1b[39m\x1b[2m not compared (2)\x1b[22m');
    expect(text).toContain('\x1b[2mauth\x1b[22m');
    expect(text).toContain('\x1b[2m· vault\x1b[22m');
  });

  test('says the schemas a pull request took off the list on a row of their own, with who and where', () => {
    expect(
      shown({ compared: ['public'], notCompared: ['auth'], removed: ['billing', 'audit'] })
    ).toBe(
      [
        '  Schemas',
        '    ✓ compared (1)       public   (bfloo/config.yaml)',
        '    – not compared (1)   auth',
        '    ⚠ taken off (2)      billing · audit   (by this pull request, in bfloo/config.yaml)',
        ''
      ].join('\n')
    );
  });

  test('has no such row for a run that took none off, or one whose record has no such list', () => {
    expect(shown({ removed: [] })).toBe(shown({}));
  });

  test('paints the warning mark of a typo in the warning colour', () => {
    const text = shown({ compared: [], notFound: ['pubic'] }, 16);

    expect(text).toContain('pubic \x1b[33m⚠\x1b[39m in no database');
  });

  test('keeps the warning mark of a typo on the line of its words when the row wraps', () => {
    const compared = ['sch0', 'sch1x', 'sch2xx', 'sch4xxxx', 'sch5xxxxx'];

    const lines = shown({ compared, notFound: ['sch3xxx'] }, 0, 60).split('\n');

    expect(lines.some((line) => line.endsWith('⚠'))).toBe(false);
    expect(lines.join('\n')).toContain('⚠ in no database');
  });
});
