// What bfloo reads of docker's answers: the labelled containers listed, which of them an earlier
// run left behind, the port Docker picked, and the arguments `docker run` starts a container with

import { describe, expect, test } from 'bun:test';

import { labelledIn, leftoversOf, portOf, runArguments } from './containers.ts';

describe('labelledIn', () => {
  test('reads a container a line, its id and its label apart by a tab', () => {
    expect(labelledIn('a1b2c3\t4242\nd4e5f6\t77\n')).toEqual([
      { id: 'a1b2c3', process: '4242' },
      { id: 'd4e5f6', process: '77' }
    ]);
  });

  test('reads a container whose label is empty, and skips blank lines', () => {
    expect(labelledIn('a1b2c3\t\n\n  \n')).toEqual([{ id: 'a1b2c3', process: '' }]);
  });

  test('reads nothing from no output', () => {
    expect(labelledIn('')).toEqual([]);
  });

  test('skips a line with no id', () => {
    expect(labelledIn('\t42\n')).toEqual([]);
  });

  test('trims spaces and carriage returns around the id and the label', () => {
    expect(labelledIn(' a1 \t 42 \r\n')).toEqual([{ id: 'a1', process: '42' }]);
  });

  test('reads an id with no tab as a container whose label is empty', () => {
    expect(labelledIn('abc\n')).toEqual([{ id: 'abc', process: '' }]);
  });
});

describe('leftoversOf', () => {
  const labelled = [
    { id: 'gone', process: '100' },
    { id: 'alive', process: '200' },
    { id: 'also-gone', process: '300' }
  ];

  test('chooses the containers whose process is no longer running', () => {
    expect(leftoversOf(labelled, (process) => process === 200)).toEqual(['gone', 'also-gone']);
  });

  test('chooses none when every process runs', () => {
    expect(leftoversOf(labelled, () => true)).toEqual([]);
  });

  test.each(['', 'abc', '0', '-5', '12x'])(
    'leaves a container whose label %p is no process id',
    (process) => {
      expect(leftoversOf([{ id: 'x', process }], () => false)).toEqual([]);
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
  test('starts a detached container removed on exit, labelled, published on localhost only', () => {
    expect(runArguments('postgres:16', 4242, 'bfloo.throwaway')).toEqual([
      'run',
      '--detach',
      '--rm',
      '--label',
      'bfloo.throwaway=4242',
      '--env',
      'POSTGRES_PASSWORD',
      '--publish',
      '127.0.0.1::5432',
      'postgres:16'
    ]);
  });
});
