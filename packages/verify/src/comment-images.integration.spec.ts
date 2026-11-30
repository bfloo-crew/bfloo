// The images of the pull request comment held to the CLI's table of them: every row of
// `COMMENT_IMAGES` has a file in `assets/comment/`, every file there a row, each file's size and
// title are the table's, and each is safe to serve to every reader of a pull request (no script, no
// external reference, no `foreignObject`), with `role="img"`

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { COMMENT_IMAGES, COMMENT_IMAGES_FOLDER } from '../../cli/src/report/constants.ts';
import { ROOT } from './test/checks.ts';

// The folder the files are in, from the repository's root
const FOLDER = join(ROOT, COMMENT_IMAGES_FOLDER);

// Everything in the folder, by name
const FILES = readdirSync(FOLDER).sort();

// The SVG files in the folder, by name
const SVG_FILES = FILES.filter((file) => file.endsWith('.svg'));

// What a file may not hold, each as the pattern that finds it
const FORBIDDEN = [
  /<script\b/i,
  /<foreignObject\b/i,
  /<!ENTITY\b/i,
  /<\?xml-stylesheet\b/i,
  /\b(?:xlink:)?href\s*=\s*["'](?!#)/i,
  /url\(\s*["']?(?!#)/i,
  /@import\b/i,
  /\son[a-z]+\s*=/i
];

// Whether a text holds something an image served to every reader may not
function hasForbidden(text: string): boolean {
  return FORBIDDEN.some((pattern) => pattern.test(text));
}

// The text of a file in the folder
function svg(file: string): string {
  return readFileSync(join(FOLDER, file), 'utf8');
}

// The value of an attribute on the file's root `<svg>` tag, or nothing when it has none
function rootAttribute(text: string, name: string): string | undefined {
  const tag = /<svg\b[^>]*>/.exec(text)?.[0] ?? '';
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

describe('the comment images', () => {
  test('are the files of the table, no file missing and none unused', () => {
    const table = COMMENT_IMAGES.map((image) => image.file).sort();

    expect(FILES).toEqual(table);
  });

  test('are all SVG files', () => {
    expect(COMMENT_IMAGES.filter((image) => !image.file.endsWith('.svg'))).toEqual([]);
  });

  test('are the size the table gives, in width, height and viewBox', () => {
    const wrong = COMMENT_IMAGES.filter((image) => {
      const text = svg(image.file);
      return (
        rootAttribute(text, 'width') !== String(image.width) ||
        rootAttribute(text, 'height') !== String(image.height) ||
        rootAttribute(text, 'viewBox') !== `0 0 ${image.width} ${image.height}`
      );
    }).map((image) => image.file);

    expect(wrong).toEqual([]);
  });

  test('are images with the words of the table as their title', () => {
    // A small icon's alternative text ends in a colon, which its title leaves out
    const wrong = COMMENT_IMAGES.filter((image) => {
      const text = svg(image.file);
      const title = /<title>([^<]*)<\/title>/.exec(text)?.[1];
      return rootAttribute(text, 'role') !== 'img' || title !== image.alt.replace(/:$/, '');
    }).map((image) => image.file);

    expect(wrong).toEqual([]);
  });

  test('hold no script, foreignObject or reference to anything outside the file', () => {
    const wrong = SVG_FILES.filter((file) => hasForbidden(svg(file)));

    expect(wrong).toEqual([]);
  });
});

describe('the rules for what an image may hold', () => {
  test.each([
    '<script>alert(1)</script>',
    '<foreignObject><div/></foreignObject>',
    '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>',
    '<?xml-stylesheet href="https://example.com/a.css"?>',
    '<image href="https://example.com/a.png"/>',
    '<use xlink:href="https://example.com/a.svg#b"/>',
    '<rect fill="url(https://example.com/a.svg#g)"/>',
    '<style>@import "https://example.com/a.css";</style>',
    '<svg onload="alert(1)">'
  ])('find %s', (text) => {
    expect(hasForbidden(text)).toBe(true);
  });

  test.each(['<use href="#a"/>', '<use xlink:href="#a"/>', '<rect fill="url(#g)"/>'])(
    'let %s pass, as it points inside the file',
    (text) => {
      expect(hasForbidden(text)).toBe(false);
    }
  );
});
