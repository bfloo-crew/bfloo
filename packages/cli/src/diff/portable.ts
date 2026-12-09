// The rule that tells whether one printed definition is the same in two databases, by the text
// printed alike or by its portable text together with the objects it uses

/**
 * The portable form of one printed definition: the text printed with the schemas of extensions on
 * the `search_path`, and the objects the definition depends on.
 */
export interface PortableDefinition {
  /** The definition printed under the portable path. */
  text: string;
  /** The objects it depends on, named and ordered as the snapshot's `uses` entries are. */
  uses: string[];
}

/**
 * Whether one definition, printed by two databases, is the same in both. An extension may sit in
 * another schema in each database, so the printed texts alone differ where nothing changed, and
 * the portable texts, printed with the schemas of extensions on the path, stand for it; but a
 * person's own function, type or collation moved to another schema prints alike in the portable
 * text too, so the objects each definition uses must be the same as well. With no portable form on
 * a side, only the printed texts can tell.
 *
 * @param printed - The definition as each database printed it.
 * @param printed.before - The earlier database's printed text.
 * @param printed.after - The later database's printed text.
 * @param portable - The portable form of the definition in each database; undefined for a side
 * that has none (a snapshot read without them).
 * @param portable.before - The earlier database's portable form.
 * @param portable.after - The later database's portable form.
 * @returns True when no portable form is on a side and the printed texts are equal; otherwise true
 * when both forms use the same objects (the same entries in the same order) and the texts are equal
 * as printed or as portable text.
 */
export function sameDefinitionAcrossDatabases(
  printed: { before: string; after: string },
  portable: { before: PortableDefinition | undefined; after: PortableDefinition | undefined }
): boolean {
  // 1. No portable form to compare on a side: the same only when printed alike
  if (portable.before === undefined || portable.after === undefined) {
    return printed.before === printed.after;
  }

  // 2. The same objects are used, in the same order: else a person's own object moved to another
  // schema would pass, as the portable text leaves its schema out
  const usesBefore = portable.before.uses;
  const usesAfter = portable.after.uses;
  if (usesBefore.length !== usesAfter.length) return false;
  if (usesBefore.some((used, index) => used !== usesAfter[index])) return false;

  // 3. The text is the same, as printed or in the portable form
  return printed.before === printed.after || portable.before.text === portable.after.text;
}
