import { describe, expect, it } from "vitest";

import { countFlattenedAsChild } from "./flattenedAsChild.ts";

// These build the shapes a release build compiles JSX to.
const identifier = (name: string) => ({ type: "Identifier", name });
const member = (object: string, property: string) => ({
  type: "MemberExpression",
  object: identifier(object),
  property: identifier(property),
});
const property = (name: string, value: unknown) => ({
  type: "ObjectProperty",
  key: identifier(name),
  value,
});
const object = (...properties: unknown[]) => ({ type: "ObjectExpression", properties });
const call = (callee: unknown, ...args: unknown[]) => ({
  type: "CallExpression",
  callee,
  arguments: args,
});
/** `jsx(component, props)`. */
const jsx = (component: unknown, props: unknown) => call(identifier("_jsx"), component, props);
const element = (component: string, ...props: unknown[]) =>
  jsx(identifier(component), object(...props));
const flat = () => element("__TamaguiNativeView");
const literal = (value: boolean) => ({ type: "BooleanLiteral", value });
const asChild = property("asChild", literal(true));
const children = (value: unknown) => property("children", value);
const link = (child: unknown) => element("Link", asChild, children(child));
const assign = (...args: unknown[]) => call(member("Object", "assign"), ...args);
const array = (...elements: unknown[]) => ({ type: "ArrayExpression", elements });
const logical = (operator: string, left: unknown, right: unknown) => ({
  type: "LogicalExpression",
  operator,
  left,
  right,
});
const moduleOf = (...body: unknown[]) => ({ type: "File", program: { type: "Program", body } });
const count = (...body: unknown[]) => countFlattenedAsChild(moduleOf(...body));

describe("countFlattenedAsChild", () => {
  it.each(["__TamaguiNativeView", "__TamaguiStableView190"])("counts a child %s", (name) => {
    expect(count(link(element(name)))).toBe(1);
  });

  it("accepts an asChild child left as a component", () => {
    expect(count(link(element("YStack", children(flat()))))).toBe(0);
  });

  it("counts every flattened child in the module", () => {
    expect(count(link(flat()), link(flat()))).toBe(2);
  });

  // A flattened child is fine where nothing adds props to it.
  it("accepts a flattened child of an element without asChild", () => {
    expect(
      count(
        element("Card", children(flat())),
        element("Card", property("asChild", literal(false)), children(flat())),
      ),
    ).toBe(0);
  });

  it.each([
    ["a variable", identifier("n")],
    ["a string", { type: "StringLiteral", value: "except-style" }],
  ])("takes an asChild of %s as on", (_form, value) => {
    expect(count(element("Link", property("asChild", value), children(flat())))).toBe(1);
  });

  it.each([
    [
      "either branch of a ternary",
      { type: "ConditionalExpression", consequent: flat(), alternate: flat() },
      2,
    ],
    ["the right of &&", logical("&&", identifier("n"), flat()), 1],
    ["either side of ||", logical("||", flat(), flat()), 2],
    ["either side of ??", logical("??", identifier("n"), flat()), 1],
    ["an array", array(flat(), identifier("n"), flat()), 2],
    [
      "a fragment",
      jsx(member("_jsxRuntime", "Fragment"), object(children(array(flat(), flat())))),
      2,
    ],
  ])("looks into %s", (_form, child, expected) => {
    expect(count(link(child))).toBe(expected);
  });

  // `<Link asChild {...rest}>` and `<Link {...rest} asChild>`.
  it.each([
    ["apart from the child", assign(object(asChild), identifier("rest"), object(children(flat())))],
    ["beside the child", assign(object(), identifier("rest"), object(asChild, children(flat())))],
    [
      "in an object spread",
      object({ type: "SpreadElement", argument: object(asChild) }, children(flat())),
    ],
  ])("merges props with asChild %s", (_form, props) => {
    expect(count(jsx(identifier("Link"), props))).toBe(1);
  });

  it("lets a later prop win", () => {
    const off = object(property("asChild", literal(false)), children(flat()));

    expect(count(jsx(identifier("Link"), assign(object(asChild), off)))).toBe(0);
  });

  // Babel's AST can point back at a node it already holds.
  it("ends on an AST that refers to itself", () => {
    const node: Record<string, unknown> = { type: "File" };
    node["self"] = node;

    expect(countFlattenedAsChild(node)).toBe(0);
  });
});
