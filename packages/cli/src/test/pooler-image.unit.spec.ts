// How the pooler specs read their image from the harness's pgbouncer.Dockerfile: the FROM line,
// past the comments, and what it refuses; and that the Dockerfile in the repository is one it reads

import { describe, expect, test } from 'bun:test';

import { PGBOUNCER_IMAGE, pgbouncerImageFrom } from './pooler.fixtures.ts';

// A digest, in the form a registry gives it
const DIGEST = `sha256:${'a'.repeat(64)}`;

describe('pgbouncerImageFrom', () => {
  test('reads the FROM line, past the comments that name other images', () => {
    const text = `# FROM postgres:17-alpine@${DIGEST}\nFROM edoburu/pgbouncer:v1.26.1-p0@${DIGEST}\n`;

    expect(pgbouncerImageFrom(text)).toBe(`edoburu/pgbouncer:v1.26.1-p0@${DIGEST}`);
  });

  test.each([
    { name: 'another image', text: `FROM postgres:17-alpine@${DIGEST}\n` },
    { name: 'a tag with no digest', text: 'FROM edoburu/pgbouncer:v1.26.1-p0\n' },
    { name: 'a digest that is too short', text: 'FROM edoburu/pgbouncer:v1.26.1-p0@sha256:abc\n' },
    { name: 'no FROM line', text: '# nothing\n' }
  ])('refuses $name', ({ text }) => {
    expect(() => pgbouncerImageFrom(text)).toThrow('pgbouncer.Dockerfile has no line FROM');
  });
});

describe('PGBOUNCER_IMAGE', () => {
  test("is the image of the harness's pgbouncer.Dockerfile, a tag and a digest", () => {
    expect(PGBOUNCER_IMAGE).toMatch(/^edoburu\/pgbouncer:v\d+(\.\d+)+-p\d+@sha256:[0-9a-f]{64}$/);
  });
});
