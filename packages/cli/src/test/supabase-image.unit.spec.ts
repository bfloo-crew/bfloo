// How the Supabase spec reads its image from the harness's supabase.Dockerfile: the FROM line, past
// the comments, and what it refuses; and that the Dockerfile in the repository is one it reads

import { describe, expect, test } from 'bun:test';

import { SUPABASE_IMAGE, SUPABASE_MAJOR, supabaseImageFrom } from './supabase.fixtures.ts';

// A digest, in the form a registry gives it
const DIGEST = `sha256:${'a'.repeat(64)}`;

describe('supabaseImageFrom', () => {
  test('reads the FROM line, past the comments that name other images', () => {
    const text = `# FROM postgres:17-alpine@${DIGEST}\nFROM supabase/postgres:17.12.0.002@${DIGEST}\n`;

    expect(supabaseImageFrom(text)).toBe(`supabase/postgres:17.12.0.002@${DIGEST}`);
  });

  test.each([
    { name: 'another image', text: `FROM postgres:17-alpine@${DIGEST}\n` },
    { name: 'a tag with no digest', text: 'FROM supabase/postgres:17.12.0.002\n' },
    { name: 'a digest that is too short', text: 'FROM supabase/postgres:17.12.0.002@sha256:abc\n' },
    { name: 'no FROM line', text: '# nothing\n' }
  ])('refuses $name', ({ text }) => {
    expect(() => supabaseImageFrom(text)).toThrow('supabase.Dockerfile has no line FROM');
  });
});

describe('SUPABASE_IMAGE', () => {
  test("is the image of the harness's supabase.Dockerfile, a tag and a digest", () => {
    expect(SUPABASE_IMAGE).toMatch(/^supabase\/postgres:\d+(\.\d+)+@sha256:[0-9a-f]{64}$/);
  });
});

describe('SUPABASE_MAJOR', () => {
  test('is the major of the image’s tag, one bfloo works with', () => {
    expect(SUPABASE_IMAGE).toContain(`supabase/postgres:${SUPABASE_MAJOR}.`);
    expect(SUPABASE_MAJOR).toBeGreaterThanOrEqual(15);
    expect(SUPABASE_MAJOR).toBeLessThanOrEqual(18);
  });
});
