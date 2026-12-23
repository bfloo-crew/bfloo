// What bfloo reads of docker's answers: the labelled containers listed, which of them an earlier
// run left behind (the run's place, its process and its latest end, as of 2026-12-23), the port
// Docker picked, and the arguments `docker run` starts a container with

import { describe, expect, test } from 'bun:test';

import type { Sweeper } from '../lib/process.ts';
import { labelledIn, leftoversOf, portOf, runArguments, throwawayLabelOf } from './containers.ts';

// The latest end of a run that may still be going: a second after the sweep's moment
const IN_TIME = '2026-12-23T10:00:01.000Z';

// The latest end of a run that can't be going any more: a second before it
const OUT_OF_TIME = '2026-12-23T09:59:59.000Z';

// A sweep in the place `aa11`, at ten o'clock, that sees the process 200 alone
const SWEEPER: Sweeper = {
  place: 'aa11',
  now: Date.parse('2026-12-23T10:00:00.000Z'),
  isRunning: (process) => process === 200
};

describe('labelledIn', () => {
  test('reads a container a line, its id and its two labels apart by tabs', () => {
    expect(labelledIn(`a1b2c3\taa11/42\t${IN_TIME}\nd4e5f6\tbb22/7\t${OUT_OF_TIME}\n`)).toEqual([
      { id: 'a1b2c3', run: 'aa11/42', until: IN_TIME },
      { id: 'd4e5f6', run: 'bb22/7', until: OUT_OF_TIME }
    ]);
  });

  test('reads a container whose labels are empty, and skips blank lines', () => {
    expect(labelledIn('a1b2c3\t\t\n\n  \n')).toEqual([{ id: 'a1b2c3', run: '', until: '' }]);
  });

  test('reads a container of a 0.1 release, which has one label', () => {
    expect(labelledIn('a1b2c3\t4242\t\n')).toEqual([{ id: 'a1b2c3', run: '4242', until: '' }]);
  });

  test('reads nothing from no output', () => {
    expect(labelledIn('')).toEqual([]);
  });

  test('skips a line with no id', () => {
    expect(labelledIn('\t42\n')).toEqual([]);
  });

  test('trims spaces and carriage returns around the id and the labels', () => {
    expect(labelledIn(' a1 \t 42 \t x \r\n')).toEqual([{ id: 'a1', run: '42', until: 'x' }]);
  });

  test('reads an id with no tab as a container whose labels are empty', () => {
    expect(labelledIn('abc\n')).toEqual([{ id: 'abc', run: '', until: '' }]);
  });
});

describe('leftoversOf', () => {
  test.each([
    { of: 'a run here that still goes', run: 'aa11/200', until: IN_TIME, removed: [] },
    { of: 'a run here whose process is gone', run: 'aa11/100', until: IN_TIME, removed: ['x'] },
    { of: 'a run elsewhere, in time', run: 'bb22/100', until: IN_TIME, removed: [] },
    { of: 'a run elsewhere, out of time', run: 'bb22/100', until: OUT_OF_TIME, removed: ['x'] },
    { of: 'an id given to another since', run: 'aa11/200', until: OUT_OF_TIME, removed: ['x'] },
    { of: 'a place that was unknown, in time', run: 'unknown1f/100', until: IN_TIME, removed: [] }
  ])('of the container of $of, chooses $removed', ({ run, until, removed }) => {
    expect(leftoversOf([{ id: 'x', run, until }], SWEEPER)).toEqual([...removed]);
  });

  test('chooses each container by its own labels', () => {
    const labelled = [
      { id: 'gone', run: 'aa11/100', until: IN_TIME },
      { id: 'alive', run: 'aa11/200', until: IN_TIME },
      { id: 'also-gone', run: 'aa11/300', until: IN_TIME }
    ];

    expect(leftoversOf(labelled, SWEEPER)).toEqual(['gone', 'also-gone']);
  });

  test.each([
    '',
    '100',
    'abc',
    'aa11/',
    'aa11/0',
    'aa11/-5',
    'aa11/12x',
    '/100',
    'aa11/100/1',
    'AA 11/100'
  ])(
    'leaves a container whose throwaway label %p is not as bfloo writes it, however old',
    (run) => {
      expect(leftoversOf([{ id: 'x', run, until: OUT_OF_TIME }], SWEEPER)).toEqual([]);
    }
  );

  test.each(['', '0', 'yesterday', '2026-12-23', '2026-13-45T99:00:00.000Z'])(
    'leaves a container whose until label %p says no moment, its process gone or not',
    (until) => {
      expect(leftoversOf([{ id: 'x', run: 'aa11/100', until }], SWEEPER)).toEqual([]);
    }
  );
});

describe('portOf', () => {
  test('reads the port published on 127.0.0.1', () => {
    expect(portOf('127.0.0.1:49153\n')).toBe(49_153);
  });

  test('ignores a port published on another host', () => {
    expect(portOf('0.0.0.0:49153\n[::]:49153\n')).toBeUndefined();
  });

  test('reads the line on 127.0.0.1 among others', () => {
    expect(portOf('[::1]:50000\n127.0.0.1:50001\n')).toBe(50_001);
  });

  test('reads no port from an empty answer', () => {
    expect(portOf('')).toBeUndefined();
  });

  test('ignores a host that only ends like 127.0.0.1, and a host with no port digits', () => {
    expect(portOf('127.0.0.1:\n10.127.0.0.1:1\n')).toBeUndefined();
  });
});

describe('runArguments', () => {
  // The mark of a run: process 4242 of the place `aa11`
  const MARK = { place: 'aa11', processId: 4242, until: Date.parse(IN_TIME) };

  test('starts a detached container removed on exit, labelled, published on localhost only', () => {
    expect(runArguments('postgres:16', MARK)).toEqual([
      'run',
      '--detach',
      '--rm',
      '--label',
      'bfloo.throwaway=aa11/4242',
      '--label',
      `bfloo.until=${IN_TIME}`,
      '--env',
      'POSTGRES_PASSWORD',
      '--publish',
      '127.0.0.1::5432',
      'postgres:16'
    ]);
  });

  test('writes labels a sweep reads back as the same run', () => {
    const [, , , , , , until = ''] = runArguments('postgres:16', MARK);
    const written = {
      id: 'x',
      run: throwawayLabelOf(MARK),
      until: until.replace('bfloo.until=', '')
    };

    expect(leftoversOf([written], SWEEPER)).toEqual(['x']);
    expect(leftoversOf([written], { ...SWEEPER, isRunning: () => true })).toEqual([]);
    expect(leftoversOf([written], { ...SWEEPER, place: 'bb22' })).toEqual([]);
    expect(leftoversOf([written], { ...SWEEPER, place: 'bb22', now: MARK.until + 1 })).toEqual([
      'x'
    ]);
  });
});
