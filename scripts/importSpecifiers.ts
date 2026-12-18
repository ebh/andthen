import { dirname, join } from "node:path/posix";
import ts from "typescript";

export type ImportContext = {
  beforePath: string;
  afterPath: string;
  newPathByOldPath: ReadonlyMap<string, string>;
  existsBefore: (path: string) => boolean;
  existsAfter: (path: string) => boolean;
};

/**
 * A relative module name resolves to a file that exists, from its own file's folder: the old name
 * in the old tree, the new name in the new one. A renamed target counts as the same file, and a
 * name that resolves to no file is a change. A package name must not change. Whitespace and
 * comments are ignored, except comments that direct a tool, such as `@ts-expect-error`. A call
 * whose argument is more than one string, such as `import("./a" + s)`, counts as code.
 */
export function differsOnlyInMovedImports(
  before: string,
  after: string,
  context: ImportContext,
): boolean {
  const old = tokensOf(before, context.beforePath);
  const current = tokensOf(after, context.afterPath);
  if (old.text !== current.text || old.specifiers.length !== current.specifiers.length) {
    return false;
  }

  return old.specifiers.every((specifier, index) =>
    sameTarget(specifier, current.specifiers[index] ?? "", context),
  );
}

type Tokens = { text: string; specifiers: string[] };

const MODULE_CALLS = new Set([
  "require",
  "vi.mock",
  "vi.doMock",
  "vi.importActual",
  "vi.importMock",
]);

function tokensOf(source: string, path: string): Tokens {
  const kind = path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
  const specifiers: string[] = [];
  const parts: string[] = [];

  const visit = (node: ts.Node): void => {
    if (isModuleName(node)) {
      specifiers.push(node.text);
      parts.push("<module>");
      return;
    }
    if (ts.isJSDoc(node)) {
      return;
    }
    const children = withoutTrailingComma(node.getChildren(file));
    if (children.length === 0) {
      parts.push(
        ...directiveComments(file, node),
        `${ts.SyntaxKind[node.kind]}:${node.getText(file)}`,
      );
      return;
    }
    parts.push(`(${ts.SyntaxKind[node.kind]}`);
    children.forEach(visit);
    parts.push(")");
  };
  visit(file);

  return { text: parts.join(" "), specifiers };
}

const TOOL_DIRECTIVE =
  /@vitest-environment|@ts-expect-error|@ts-ignore|@ts-nocheck|eslint-|oxlint-|istanbul ignore|[cv]8 ignore|stryker|@jsx/i;

function directiveComments(file: ts.SourceFile, node: ts.Node): string[] {
  if (node.kind === ts.SyntaxKind.JsxText) {
    return [];
  }

  return [
    ...(ts.getLeadingCommentRanges(file.text, node.getFullStart()) ?? []),
    ...(ts.getTrailingCommentRanges(file.text, node.getEnd()) ?? []),
  ]
    .map((range) => file.text.slice(range.pos, range.end))
    .filter((comment) => TOOL_DIRECTIVE.test(comment))
    .map((comment) => `directive:${comment.replace(/\s+/g, " ")}`);
}

function withoutTrailingComma(children: readonly ts.Node[]): readonly ts.Node[] {
  return children.at(-1)?.kind === ts.SyntaxKind.CommaToken ? children.slice(0, -1) : children;
}

function isModuleName(node: ts.Node): node is ts.StringLiteralLike {
  if (!ts.isStringLiteralLike(node)) {
    return false;
  }
  const { parent } = node;

  return (
    ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
      parent.moduleSpecifier === node) ||
    (ts.isExternalModuleReference(parent) && parent.expression === node) ||
    (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) ||
    (ts.isCallExpression(parent) && parent.arguments[0] === node && isModuleCall(parent))
  );
}

function isModuleCall({ expression }: ts.CallExpression): boolean {
  return expression.kind === ts.SyntaxKind.ImportKeyword || MODULE_CALLS.has(expression.getText());
}

function sameTarget(oldName: string, newName: string, context: ImportContext): boolean {
  if (!isRelative(oldName) || !isRelative(newName)) {
    return oldName === newName;
  }

  const oldFile = resolvedFile(oldName, context.beforePath, context.existsBefore);
  const newFile = resolvedFile(newName, context.afterPath, context.existsAfter);

  return (
    oldFile !== undefined &&
    newFile !== undefined &&
    (context.newPathByOldPath.get(oldFile) ?? oldFile) === newFile
  );
}

function isRelative(name: string): boolean {
  return name.startsWith("./") || name.startsWith("../");
}

const SCRIPT_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];

/** The file a relative module name reaches, in the order TypeScript tries: the path itself, then with an extension, then as a folder's index. */
function resolvedFile(
  name: string,
  fromFile: string,
  exists: (path: string) => boolean,
): string | undefined {
  const path = join(dirname(fromFile), name);
  const withoutJsExtension = path.replace(/\.(?:[cm]?js|jsx)$/, "");
  const candidates = [
    path,
    ...SCRIPT_EXTENSIONS.map((extension) => `${path}${extension}`),
    ...[".ts", ".tsx"].map((extension) => `${withoutJsExtension}${extension}`),
    ...SCRIPT_EXTENSIONS.map((extension) => `${path}/index${extension}`),
  ];

  return candidates.find(exists);
}
