import { defineConfig, globalIgnores } from "eslint/config";
import oxlint from "eslint-plugin-oxlint";
import tseslint from "typescript-eslint";

const SHAPE_MESSAGE =
  "Row and domain shapes are inferred from Zod schemas; see .claude/rules/database.md.";
const OBJECT_MESSAGE =
  "Row and table shapes live in rows.ts, tableSchemas.ts and typeSchemas.ts; see .claude/rules/database.md.";
const noShapes = [
  { selector: "TSInterfaceDeclaration", message: SHAPE_MESSAGE },
  { selector: "TSTypeLiteral", message: SHAPE_MESSAGE },
  { selector: "TSMappedType", message: SHAPE_MESSAGE },
];
const SCHEMA_FILES = [
  "src/worker/db/rows.ts",
  "src/worker/db/tableSchemas.ts",
  "src/worker/db/typeSchemas.ts",
];

const noHermesGaps = [
  {
    selector: "CallExpression[callee.property.name='toSorted']",
    message:
      "Hermes has no Array.prototype.toSorted. Sort a copy with [...items].sort() and disable unicorn/no-array-sort on that line.",
  },
  {
    selector: "MemberExpression[object.name='Intl'][property.name='ListFormat']",
    message: "Hermes has no Intl.ListFormat. Join the words yourself.",
  },
];
const WIDTH_BREAKPOINT_MESSAGE =
  "A width breakpoint takes a phone on its side for a tablet. Arrange by useStoryLayout().kind; see docs/design.md.";
const BREAKPOINT_NAME = "(max-)?(xxxs|xxs|xs|sm|md|lg|xl|xxl)";
// A clause starts a style string, or follows a space, another condition or a container's "@".
const IN_STYLE_STRING = `/(^|[\\s:@])${BREAKPOINT_NAME}:/`;
// `useMedia` also names the two widest by number.
const MEDIA_KEY = `/^(${BREAKPOINT_NAME}|(max-)?(100|200))$/`;
const noWidthBreakpoints = [
  `Literal[value=${IN_STYLE_STRING}]`,
  `TemplateElement[value.raw=${IN_STYLE_STRING}]`,
  // Called by its own name, or off the library's namespace.
  ...["callee.name", "callee.property.name"].flatMap((call) => [
    `VariableDeclarator[init.${call}='useMedia'] > ObjectPattern > Property[key.name=${MEDIA_KEY}]`,
    `VariableDeclarator[init.${call}='useMedia'] > ObjectPattern > Property[key.value=${MEDIA_KEY}]`,
    // Read any other way, what is taken from it can't be told.
    `VariableDeclarator[init.${call}='useMedia'] > ObjectPattern > RestElement`,
    `:not(VariableDeclarator[id.type='ObjectPattern']) > CallExpression[${call}='useMedia']`,
  ]),
  // Under another name, none of the above sees it.
  "ImportSpecifier[imported.name='useMedia']:not([local.name='useMedia'])",
].map((selector) => ({ selector, message: WIDTH_BREAKPOINT_MESSAGE }));
const SERIF_MESSAGE =
  'The serif is for words in a story and for the brand; see .claude/rules/ui.md, "Type".';
const noSerif = [
  {
    selector: "JSXAttribute[name.name='fontFamily'] Literal[value='story']",
    message: SERIF_MESSAGE,
  },
  { selector: "Property[key.name='fontFamily'] Literal[value='story']", message: SERIF_MESSAGE },
  { selector: "Literal[value=/SourceSerif4/]", message: SERIF_MESSAGE },
  {
    selector: "ImportSpecifier[imported.name=/^(wordmarkStyle|landingHeadlineStyle)$/]",
    message: SERIF_MESSAGE,
  },
];
const SERIF_FILES = [
  // The home page's title, which stands in for the wordmark.
  "src/ui/shell/AppNavigator.native.tsx",
  "src/ui/shell/textStyles.ts",
  "src/ui/shell/Wordmark.tsx",
  "src/ui/screens/ArrivedFromBrowser.tsx",
  "src/ui/screens/Home.tsx",
  // The home page's opening line, again beside the sign-in form.
  "src/ui/screens/SignIn.tsx",
  "src/ui/domain-components/JoinStory.tsx",
  "src/ui/domain-components/LeftStory.tsx",
  "src/ui/domain-components/NameChanged.tsx",
  "src/ui/domain-components/MyStories.tsx",
  // The ¶ sign.
  "src/ui/domain-components/NewParagraph.tsx",
  "src/ui/domain-components/PassageField.tsx",
  "src/ui/domain-components/StoryText.tsx",
  "src/ui/domain-components/SuggestionList.tsx",
  "src/ui/domain-components/SuggestionReport.tsx",
  "src/ui/domain-components/WhoWroteWhat.tsx",
  "src/ui/domain-components/WritingField.tsx",
];

// oxlint runs first and owns every rule it implements; the oxlint config goes last so ESLint
// switches those rules off and runs only what oxlint lacks.
export default defineConfig(
  globalIgnores([
    "dist/**",
    "dist-go/**",
    ".expo/**",
    ".tamagui/**",
    "reports/**",
    ".stryker-tmp/**",
    ".wrangler/**",
    ".local/**",
    "test-results/**",
    "playwright-report/**",
    // Built by `pnpm maestro`.
    "e2e/store-app/scripts/**",
    // Plain CommonJS that Expo loads; no tsconfig covers it.
    "fingerprint.config.cjs",
    "worker-configuration.d.ts",
  ]),
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
    },
  },
  // The store apps' Hermes has no Array.prototype.toSorted and no Intl.ListFormat; see docs/constraints.md. The Worker runs on V8.
  // TODO(#360): a systematic answer to built-ins Hermes lacks may replace this rule.
  {
    files: ["src/{app,client,shared,ui}/**/*.{ts,tsx}", "src/entry*.ts"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": ["error", ...noHermesGaps, ...noWidthBreakpoints],
    },
  },
  // A later block replaces the rule's options, so this one repeats those above.
  {
    files: ["src/ui/**/*.{ts,tsx}"],
    ignores: [...SERIF_FILES, "**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": ["error", ...noHermesGaps, ...noWidthBreakpoints, ...noSerif],
    },
  },
  // oxlint has no no-restricted-syntax, so the database shape rules live here.
  {
    files: ["src/worker/db/**/*.ts"],
    ignores: ["src/worker/db/**/*.test.ts"],
    rules: { "no-restricted-syntax": ["error", ...noShapes] },
  },
  // A later block replaces the rule's options, so this one repeats noShapes.
  {
    files: ["src/worker/db/**/*.ts"],
    ignores: [...SCHEMA_FILES, "src/worker/db/**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...noShapes,
        {
          selector:
            "CallExpression[callee.object.name='z'][callee.property.name=/^(object|strictObject|looseObject)$/]",
          message: OBJECT_MESSAGE,
        },
        {
          selector:
            "ImportDeclaration[source.value='zod'] ImportSpecifier[imported.name=/^(object|strictObject|looseObject)$/]",
          message: OBJECT_MESSAGE,
        },
        {
          selector: "CallExpression[callee.property.name=/^(extend|safeExtend|merge)$/]",
          message:
            "Row shapes are built in rows.ts, from the table schemas; see .claude/rules/database.md.",
        },
      ],
    },
  },
  oxlint.buildFromOxlintConfigFile("./.oxlintrc.json", { typeAware: true }),
);
