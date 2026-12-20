// `pairDomainsMadeAgain` on identities made by hand: what pairs a domain made again under its name,
// and each thing that keeps a pair from being made, the ones a database cannot be made to show
// (a name that could not be read, a type with no facts) included

import { describe, expect, test } from 'bun:test';

import { emptyIdentities } from '../snapshot/identities.ts';
import type { Identities, Identity, IdentityResult, TypeFacts } from '../snapshot/types.ts';
import { pairDomainsMadeAgain } from './domains-made-again.ts';
import { compositeFacts, INTEGER_FACTS, named } from './hand-snapshots.fixtures.ts';

// The id of the type `integer`, the same object in both snapshots
const INTEGER = 23;

// The domain `public.d` over the type given, with no modifier
function domainOver(base: Identity): Identity {
  return {
    kind: 'type',
    owner: { schema: 'public' },
    name: 'd',
    typeKind: 'domain',
    base: { type: base, modifier: -1 }
  };
}

// A type of `public` of the kind given, no domain
function typeOfKind(name: string, typeKind: 'enum' | 'composite'): Identity {
  return { kind: 'type', owner: { schema: 'public' }, name, typeKind, base: null };
}

// The facts of an enum type
const ENUM_FACTS: TypeFacts = { ...INTEGER_FACTS, kind: 'enum' };

// The facts of a domain over the type of the id given
function domainFacts(baseType: number): TypeFacts {
  return { ...INTEGER_FACTS, kind: 'domain', baseType };
}

// The facts of an array of the type of the id given
function arrayFacts(element: number): TypeFacts {
  return { ...INTEGER_FACTS, length: -1, byValue: false, element };
}

// One snapshot's identities: each type id with what it was named and its facts, if any
function sideOf(types: readonly (readonly [number, IdentityResult, TypeFacts?])[]): Identities {
  const identities = emptyIdentities();
  const names = new Map<number, IdentityResult>();
  const facts = new Map<number, TypeFacts>();
  for (const [id, name, fact] of types) {
    names.set(id, name);
    if (fact !== undefined) facts.set(id, fact);
  }
  return { names: { ...identities.names, type: names }, types: facts };
}

// The domain `public.d` over `integer`, with its array, under the ids given
function domainOverInteger(id: number, arrayId: number) {
  const d = domainOver(named('type', 'integer'));
  return [
    [id, { identity: d }, domainFacts(INTEGER)],
    [arrayId, { identity: { kind: 'array', of: d } }, arrayFacts(id)],
    [INTEGER, { identity: named('type', 'integer') }, INTEGER_FACTS]
  ] as const;
}

// No enum type made again
const NO_ENUMS = new Map<number, number>();

describe('pairDomainsMadeAgain', () => {
  test('pairs a domain made again over the same type, and its array', () => {
    const before = sideOf(domainOverInteger(1000, 1001));
    const after = sideOf(domainOverInteger(2000, 2001));

    const paired = pairDomainsMadeAgain(
      [
        [1000, 2000],
        [1001, 2001]
      ],
      before,
      after,
      NO_ENUMS
    );

    expect([...paired]).toEqual([
      [1000, 2000],
      [1001, 2001]
    ]);
  });

  test('pairs a domain over an enum type made again under its name', () => {
    const s = typeOfKind('s', 'enum');
    const side = (domain: number, type: number) =>
      sideOf([
        [domain, { identity: domainOver(s) }, domainFacts(type)],
        [type, { identity: s }, ENUM_FACTS]
      ]);

    const paired = pairDomainsMadeAgain(
      [[1000, 2000]],
      side(1000, 500),
      side(2000, 600),
      new Map([[500, 600]])
    );

    expect([...paired]).toEqual([[1000, 2000]]);
  });

  test('pairs no domain over an enum type that was not made again', () => {
    const s = typeOfKind('s', 'enum');
    const side = (domain: number, type: number) =>
      sideOf([
        [domain, { identity: domainOver(s) }, domainFacts(type)],
        [type, { identity: s }, ENUM_FACTS]
      ]);

    const paired = pairDomainsMadeAgain([[1000, 2000]], side(1000, 500), side(2000, 600), NO_ENUMS);

    expect(paired.size).toBe(0);
  });

  test('pairs no domain over a composite type made again, whose attributes are not compared', () => {
    const c = typeOfKind('c', 'composite');
    const side = (domain: number, type: number) =>
      sideOf([
        [domain, { identity: domainOver(c) }, domainFacts(type)],
        [type, { identity: c }, compositeFacts([['a']])]
      ]);

    const paired = pairDomainsMadeAgain([[1000, 2000]], side(1000, 500), side(2000, 600), NO_ENUMS);

    expect(paired.size).toBe(0);
  });

  test('pairs no domain made again over another type', () => {
    const before = sideOf(domainOverInteger(1000, 1001));
    const after = sideOf([
      [2000, { identity: domainOver(named('type', 'bigint')) }, domainFacts(20)],
      [20, { identity: named('type', 'bigint') }, INTEGER_FACTS]
    ]);

    const paired = pairDomainsMadeAgain([[1000, 2000]], before, after, NO_ENUMS);

    expect(paired.size).toBe(0);
  });

  test('pairs no domain whose earlier id the later snapshot still names, nor whose later id the earlier did', () => {
    const before = sideOf([...domainOverInteger(1000, 1001), ...domainOverInteger(2000, 2001)]);
    const after = sideOf([...domainOverInteger(1000, 1001), ...domainOverInteger(2000, 2001)]);

    const paired = pairDomainsMadeAgain([[1000, 2000]], before, after, NO_ENUMS);

    expect(paired.size).toBe(0);
  });

  test('pairs no domain a side could not name', () => {
    const before = sideOf(domainOverInteger(1000, 1001));
    const after = sideOf([
      [2000, { problem: 'no type has the id 2000' }, domainFacts(INTEGER)],
      [INTEGER, { identity: named('type', 'integer') }, INTEGER_FACTS]
    ]);

    const paired = pairDomainsMadeAgain([[1000, 2000]], before, after, NO_ENUMS);

    expect(paired.size).toBe(0);
  });

  test('pairs no domain a side holds no facts for', () => {
    const before = sideOf(domainOverInteger(1000, 1001));
    const after = sideOf([[2000, { identity: domainOver(named('type', 'integer')) }]]);

    const paired = pairDomainsMadeAgain([[1000, 2000]], before, after, NO_ENUMS);

    expect(paired.size).toBe(0);
  });

  test('pairs no type that is no domain', () => {
    const before = sideOf([[1000, { identity: named('type', 'integer') }, INTEGER_FACTS]]);
    const after = sideOf([[2000, { identity: named('type', 'integer') }, INTEGER_FACTS]]);

    const paired = pairDomainsMadeAgain([[1000, 2000]], before, after, NO_ENUMS);

    expect(paired.size).toBe(0);
  });
});
