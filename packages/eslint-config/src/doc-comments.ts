// The doc-comment guide (docs/doc-comments.md), as far as lint can hold it: what needs a doc, and
// how its tags are written. Review checks the rest: that a doc is true, that its tables list every
// field and option, an object constant's keys, a factory's properties, `export { … }` lists, and
// the `@typeParam` of a generic arrow function or method (require-template sees only declarations)

import type { Linter } from 'eslint';
import jsdoc from 'eslint-plugin-jsdoc';

// Explicit extension: this is resolved by Node, which does not guess extensions the way a
// bundler does.
import { SPEC_FILES } from './test-only.ts';

// The level every rule of the guide reports at
const LEVEL = 'error';

// A member of a type: a field, a method, or a call or construct signature
const MEMBER =
  ':matches(TSPropertySignature, TSMethodSignature, TSCallSignatureDeclaration, TSConstructSignatureDeclaration)';

// …but not one in the shape of a parameter or a return, a type parameter's constraint or default,
// or the pattern a conditional type tests: none of those is a field a caller hovers
const NOT_A_SHAPE = `:not(:matches(TSFunctionType, TSConstructorType, TSMethodSignature, TSCallSignatureDeclaration, TSConstructSignatureDeclaration, TSTypeParameterDeclaration) ${MEMBER}):not(TSConditionalType > .extendsType ${MEMBER})`;

// An overloaded function's implementation gets no doc: callers only ever see the overloads, and
// each overload needs its own, since one without shows the first one's text on hover
const NOT_IMPLEMENTATION =
  ':not(ExportNamedDeclaration[declaration.type="TSDeclareFunction"] + ExportNamedDeclaration[declaration.type="FunctionDeclaration"])';

// The same for an overloaded method of a class
const NOT_METHOD_IMPLEMENTATION =
  ':not(MethodDefinition[value.type="TSEmptyBodyFunctionExpression"] + MethodDefinition[value.type="FunctionExpression"])';

// An exported class's public surface. A member that implements an interface or overrides a base
// class inherits that doc on hover, so it gets none of its own
const CLASS_BODY =
  'ExportNamedDeclaration > ClassDeclaration:not([implements.length>0]) > ClassBody';

// A member of that surface: neither private, protected nor `#`-named, and no override
const PUBLIC =
  '[accessibility!=/^(private|protected)$/]:not([key.type="PrivateIdentifier"]):not([override=true])';

// Each context names the export rather than leaning on `publicOnly`, which stops checking the
// fields of an object written in place in a field once the exported type has a doc. The export
// statement is what a doc sits on: selecting the declaration inside it misses a doc above
// `export const`
const DOCUMENTED = [
  `ExportNamedDeclaration[declaration.type=/^(FunctionDeclaration|TSDeclareFunction|ClassDeclaration|VariableDeclaration|TSTypeAliasDeclaration|TSInterfaceDeclaration|TSEnumDeclaration)$/]${NOT_IMPLEMENTATION}`,
  'ExportDefaultDeclaration[declaration.type=/^(FunctionDeclaration|ClassDeclaration)$/]',
  // A member of an exported type, an object written in place in a member included, and each
  // member of a union of object shapes
  `:matches(ExportNamedDeclaration > TSTypeAliasDeclaration, ExportNamedDeclaration > TSInterfaceDeclaration) ${MEMBER}${NOT_A_SHAPE}`,
  `${CLASS_BODY} > PropertyDefinition${PUBLIC}`,
  `${CLASS_BODY} > PropertyDefinition${PUBLIC} > TSTypeAnnotation ${MEMBER}${NOT_A_SHAPE}`,
  // A method is selected by its function, as the plugin's own `require.MethodDefinition` does, so
  // its exemptions below apply
  `${CLASS_BODY} > MethodDefinition${PUBLIC}${NOT_METHOD_IMPLEMENTATION} > :matches(FunctionExpression, TSEmptyBodyFunctionExpression)`,
  // A field declared as a constructor parameter (`public readonly data`): hover on `result.data`
  // reads the doc on the parameter
  `${CLASS_BODY} > MethodDefinition[kind="constructor"] > FunctionExpression > TSParameterProperty[accessibility!=/^(private|protected)$/]:not([override=true])`,
  // Globals and augmentations. One exported inside the block is left to the entries above, so it
  // isn't reported twice
  `TSModuleDeclaration[declare=true] :matches(TSInterfaceDeclaration:not(ExportNamedDeclaration > *), ${MEMBER}:not(ExportNamedDeclaration > :matches(TSInterfaceDeclaration, TSTypeAliasDeclaration) *))${NOT_A_SHAPE}`
];

// What the parameter rules treat as a function: check-param-names' own set, which takes a field
// typed as a function (`get: (id) => …`) too. require-param's default sees only declarations and
// expressions, and no-types' adds only method signatures
const SIGNATURES = [
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
  'TSDeclareFunction',
  'TSMethodSignature',
  'TSPropertySignature'
];

// The only tags a doc uses (docs/doc-comments.md, Tags)
const TAGS = ['typeParam', 'param', 'returns', 'throws', 'see'];

// Where a doc can sit, for the check on its tags. Listed, since a context of `any` is ignored once
// the rule has other contexts; a type that is exported is reached through its export, so it isn't
// reported twice
const DOC_NODES = [
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
  'TSPropertySignature',
  'TSMethodSignature',
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
  'TSInterfaceDeclaration[parent.type!="ExportNamedDeclaration"]',
  'TSTypeAliasDeclaration[parent.type!="ExportNamedDeclaration"]',
  'PropertyDefinition',
  'MethodDefinition',
  'TSParameterProperty',
  'TSEnumMember'
];

// The fixers left on only reshape what a doc already says: tag order, alignment, the hyphen after
// a name, a tag's preferred name and a type the signature already gives. None adds content, since
// the commit hook runs `eslint --fix` after the diff was read: `require-jsdoc` would add empty
// blocks and `require-param` empty tags, so theirs are off
const rulesFor = (contexts: string[]): Linter.RulesRecord => ({
  'jsdoc/require-jsdoc': [
    LEVEL,
    {
      require: { FunctionDeclaration: false },
      contexts,
      enableFixer: false,
      // A constructor with no parameters shows the class's doc on hover, and a setter beside its
      // getter would have its doc joined to the getter's. ESLint fills in the schema's default
      // (false) for an option left out, whatever the rule's docs say, so it is set here
      exemptEmptyConstructors: true,
      checkSetters: 'no-getter',
      skipInterveningOverloadedDeclarations: false
    }
  ],
  // Every parameter or none, on a type's members too; a destructured one is named by its root
  'jsdoc/require-param': [
    LEVEL,
    {
      enableFixer: false,
      ignoreWhenAllParamsMissing: true,
      checkDestructured: false,
      contexts: SIGNATURES
    }
  ],
  'jsdoc/check-param-names': [LEVEL, { checkDestructured: false }],
  // Each type parameter of a generic declaration, and none that isn't one
  'jsdoc/require-template': LEVEL,
  'jsdoc/check-template-names': LEVEL,
  'jsdoc/require-hyphen-before-param-description': [
    LEVEL,
    'always',
    { tags: { typeParam: 'always' } }
  ],
  'jsdoc/require-throws-type': LEVEL,
  // A class's `@property` tags are checked too, as by default
  'jsdoc/no-types': [LEVEL, { contexts: [...SIGNATURES, 'ClassDeclaration'] }],
  'jsdoc/check-tag-names': LEVEL,
  // Blank lines are tag-lines' call: sort-tags' default puts one before a tag it doesn't list,
  // which tag-lines removes again, and the commit hook's `eslint --fix` would loop on it
  'jsdoc/sort-tags': [LEVEL, { linesBetween: 0, tagSequence: [{ tags: TAGS }] }],
  'jsdoc/tag-lines': [LEVEL, 'never', { startLines: 1 }],
  'jsdoc/no-blank-blocks': [LEVEL, { enableFixer: false }],
  'jsdoc/escape-inline-tags': LEVEL,
  'jsdoc/check-alignment': LEVEL,
  'jsdoc/no-restricted-syntax': [
    LEVEL,
    {
      // Each context is a node type or an attribute path: the rule matches the node on its own,
      // without its ancestors, so a `>` or descendant selector never matches here
      contexts: [
        {
          context: 'TSEnumMember',
          comment: 'JsdocBlock',
          message: "An enum's doc lists every option; its members get none (docs/doc-comments.md)."
        },
        {
          context: 'ExportNamedDeclaration[declaration.declarations.0.id.type=/Pattern$/]',
          comment: 'JsdocBlock',
          message:
            'A doc on a destructured export shows on none of its names: declare each name on its own, with its own doc (docs/doc-comments.md).'
        },
        ...DOC_NODES.map((context) => ({
          context,
          comment: `JsdocBlock:has(JsdocTag:not([tag=/^(${TAGS.join('|')})$/]))`,
          message:
            'A doc uses only @typeParam, @param, @returns, @throws and @see (docs/doc-comments.md).'
        }))
      ]
    }
  ]
});

/**
 * The doc-comment rules for TypeScript, as far as lint can hold the guide (docs/doc-comments.md).
 *
 * Specs and tool configs (`*.config.ts`) are left out.
 */
export const docCommentConfig: Linter.Config = {
  files: ['**/*.ts'],
  ignores: [...SPEC_FILES, '**/*.config.ts'],
  plugins: { jsdoc },
  settings: {
    jsdoc: {
      mode: 'typescript',
      // TSDoc's name for a type parameter: `@template` is renamed
      tagNamePreference: { template: 'typeParam' }
    }
  },
  rules: rulesFor(DOCUMENTED)
};
