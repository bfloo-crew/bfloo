// The shape of the licence texts: `licences/bun.json`, the committed file of what Bun is made of,
// and the file a build puts into the program, which `bfloo licenses` reads. The scripts write both
// in this shape and the command reads it, so what is written and what is read can't drift apart

import { z } from 'zod';

// The licence texts, each by its key and as its lines, so that a change of a text shows as a change
// of its lines: a text that several parts share is kept once
const Licences_TextsSchema = z.record(z.string(), z.array(z.string()));

/**
 * One piece of software inside the program, with its licence:
 *
 * | Field     | Holds                                                                         |
 * | --------- | ----------------------------------------------------------------------------- |
 * | `name`    | What it is called: `pg`, `JavaScriptCore and WebKit`                          |
 * | `version` | Its version; left out where it has none, as a library taken at a commit       |
 * | `licence` | The name of its licence, as it is shown: `MIT`, `LGPL 2.1`, `MIT or Apache 2.0` |
 * | `source`  | Where its source is, at the version inside wherever that is known             |
 * | `asks`    | What its licence asks besides its text; left out: nothing                     |
 * | `note`    | What to say above its texts, such as that its authors gave none; left out: nothing |
 * | `texts`   | The keys of its licence texts, at least one                                   |
 *
 * What `asks` can say, of whoever passes the program on:
 *
 * | Asks     | Means                                                              | Such as       |
 * | -------- | ------------------------------------------------------------------ | ------------- |
 * | `source` | To say where the source of the part is                             | MPL, Artistic |
 * | `change` | That, and that a changed version of the part can take its place    | LGPL          |
 */
export const Licences_PartSchema = z.strictObject({
  name: z.string().min(1),
  version: z.string().min(1).optional(),
  licence: z.string().min(1),
  source: z.url(),
  asks: z.enum(['source', 'change']).optional(),
  note: z.string().min(1).optional(),
  texts: z.array(z.string()).min(1)
});

// What Bun is made of: Bun itself, its version the one the texts are for, and each part of it
const BUN_FIELDS = { itself: Licences_PartSchema, parts: z.array(Licences_PartSchema) };

/**
 * The committed file of Bun's licence texts, `packages/cli/licences/bun.json`, which
 * `scripts/bun-licences.ts` makes for one version of Bun, the version of `itself`: Bun, every part
 * of it, and the texts their keys name.
 */
export const Licences_BunSchema = z.strictObject({ ...BUN_FIELDS, texts: Licences_TextsSchema });

/**
 * The file a build puts into the program: Bfloo's own licence, Bun with its parts, the npm
 * packages the bundler put in, and the texts their keys name.
 */
export const Licences_Schema = z.strictObject({
  bfloo: Licences_PartSchema,
  bun: z.strictObject(BUN_FIELDS),
  packages: z.array(Licences_PartSchema),
  texts: Licences_TextsSchema
});
