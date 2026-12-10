// `sameDefinitionAcrossDatabases`: one printed definition told the same or not in two databases,
// by its printed texts alone, or by its portable texts and the objects each uses

import { describe, expect, test } from 'bun:test';

import { type PortableDefinition, sameDefinitionAcrossDatabases } from './portable.ts';

// A definition printed with the schema of an extension
const printedIn = (schema: string) => `uuid_generate_v4() AS ${schema}.id`;

// The portable text the definition above stands for
const portableText = 'uuid_generate_v4() AS id';

// A portable definition of the text above, using the objects given
function form(uses: string[], text = portableText): PortableDefinition {
  return { text, uses };
}

describe('sameDefinitionAcrossDatabases', () => {
  describe('with no portable form on a side', () => {
    test('is the same for the printed texts that are equal', () => {
      const printed = { before: 'a > 0', after: 'a > 0' };

      expect(sameDefinitionAcrossDatabases(printed, { before: undefined, after: undefined })).toBe(
        true
      );
      expect(sameDefinitionAcrossDatabases(printed, { before: form([]), after: undefined })).toBe(
        true
      );
      expect(sameDefinitionAcrossDatabases(printed, { before: undefined, after: form([]) })).toBe(
        true
      );
    });

    test('is not the same for printed texts that differ, whatever the other side holds', () => {
      const printed = { before: printedIn('extensions'), after: printedIn('public') };

      expect(sameDefinitionAcrossDatabases(printed, { before: undefined, after: undefined })).toBe(
        false
      );
      expect(sameDefinitionAcrossDatabases(printed, { before: form([]), after: undefined })).toBe(
        false
      );
      expect(sameDefinitionAcrossDatabases(printed, { before: undefined, after: form([]) })).toBe(
        false
      );
    });
  });

  describe('with a portable form on both sides', () => {
    const apart = { before: printedIn('extensions'), after: printedIn('public') };

    test('is the same for portable texts that are equal, the printed texts differing', () => {
      expect(sameDefinitionAcrossDatabases(apart, { before: form([]), after: form([]) })).toBe(
        true
      );
    });

    test('is the same for printed texts that are equal, the portable texts differing', () => {
      const printed = { before: 'a > 0', after: 'a > 0' };

      expect(
        sameDefinitionAcrossDatabases(printed, {
          before: form([], 'one'),
          after: form([], 'another')
        })
      ).toBe(true);
    });

    test('is not the same when neither the printed nor the portable texts are equal', () => {
      expect(
        sameDefinitionAcrossDatabases(apart, {
          before: form([], 'one'),
          after: form([], 'another')
        })
      ).toBe(false);
    });

    test('is the same for the same objects used, in the same order', () => {
      const uses = ['function extensions.f(text)', 'relation app'];

      expect(
        sameDefinitionAcrossDatabases(apart, { before: form(uses), after: form([...uses]) })
      ).toBe(true);
    });

    test('is not the same for an object used in another schema, whatever the texts', () => {
      const portable = {
        before: form(['function extensions.norm(text)']),
        after: form(['function public.norm(text)'])
      };

      expect(sameDefinitionAcrossDatabases(apart, portable)).toBe(false);
      expect(sameDefinitionAcrossDatabases({ before: 'a > 0', after: 'a > 0' }, portable)).toBe(
        false
      );
    });

    test('is not the same when one side uses more objects than the other', () => {
      expect(
        sameDefinitionAcrossDatabases(apart, {
          before: form(['relation app']),
          after: form(['relation app', 'type public.mood'])
        })
      ).toBe(false);
      expect(
        sameDefinitionAcrossDatabases(apart, { before: form(['relation app']), after: form([]) })
      ).toBe(false);
    });

    test('is not the same for the same objects in another order', () => {
      expect(
        sameDefinitionAcrossDatabases(apart, {
          before: form(['relation app', 'type public.mood']),
          after: form(['type public.mood', 'relation app'])
        })
      ).toBe(false);
    });
  });
});
