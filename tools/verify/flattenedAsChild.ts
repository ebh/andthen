import { z } from "zod";

/**
 * The components Tamagui's compiler puts in place of a stack or text it can flatten on native:
 * `__TamaguiNative…`, or `__TamaguiStable…` when a style has a theme or run-time value.
 */
const FLATTENED_COMPONENT = /^__Tamagui(Native|Stable)/;

const identifierSchema = z.object({ type: z.literal("Identifier"), name: z.string() });

/** A member access by name, such as `Object.assign` or `_jsxRuntime.Fragment`. */
const memberSchema = z.object({
  type: z.literal("MemberExpression"),
  object: z.unknown(),
  property: identifierSchema,
});

const callSchema = z.object({
  type: z.literal("CallExpression"),
  callee: z.unknown(),
  arguments: z.array(z.unknown()),
});

const objectSchema = z.object({
  type: z.literal("ObjectExpression"),
  properties: z.array(z.unknown()),
});

const propertySchema = z.object({
  type: z.literal("ObjectProperty"),
  key: identifierSchema,
  value: z.unknown(),
});

const spreadSchema = z.object({ type: z.literal("SpreadElement"), argument: z.unknown() });

const falseSchema = z.object({ type: z.literal("BooleanLiteral"), value: z.literal(false) });

const conditionalSchema = z.object({
  type: z.literal("ConditionalExpression"),
  consequent: z.unknown(),
  alternate: z.unknown(),
});

const logicalSchema = z.object({
  type: z.literal("LogicalExpression"),
  operator: z.enum(["&&", "||", "??"]),
  left: z.unknown(),
  right: z.unknown(),
});

const arraySchema = z.object({
  type: z.literal("ArrayExpression"),
  elements: z.array(z.unknown()),
});

/**
 * How many elements of a compiled module (a Babel AST) Tamagui's compiler flattened although an
 * `asChild` hands them props. `asChild` adds props to its child as the app runs, such as `onPress`.
 * The compiler cannot see them, and the plain React Native `View` it leaves behind ignores a press.
 * A flattened `Text` is counted too, although React Native's `Text` does handle one.
 *
 * Known limit: only a child written inside the `asChild` element is seen, directly or through
 * conditions, fragments and arrays. One held in a variable or passed in from another file is not.
 */
export function countFlattenedAsChild(ast: unknown): number {
  const flattened = new Set<unknown>();
  const seen = new Set<object>();
  const visit = (node: unknown): void => {
    if (typeof node !== "object" || node === null || seen.has(node)) {
      return;
    }
    seen.add(node);
    const props = propsOf(node);
    const asChild = props.get("asChild");
    if (asChild !== undefined && !falseSchema.safeParse(asChild).success) {
      for (const child of flattenedChildren(props.get("children"))) {
        flattened.add(child);
      }
    }
    Object.values(node).forEach(visit);
  };
  visit(ast);

  return flattened.size;
}

/**
 * The props an object literal or an `Object.assign` call is known to hold, the last one winning.
 * A spread compiles to `Object.assign`, and what a variable holds is unknown.
 */
function propsOf(node: unknown): Map<string, unknown> {
  return new Map(entriesOf(node));
}

function entriesOf(node: unknown): [string, unknown][] {
  const literal = objectSchema.safeParse(node);
  if (literal.success) {
    return literal.data.properties.flatMap((property) => {
      const spread = spreadSchema.safeParse(property);
      if (spread.success) {
        return entriesOf(spread.data.argument);
      }
      const parsed = propertySchema.safeParse(property);

      return parsed.success ? [[parsed.data.key.name, parsed.data.value]] : [];
    });
  }
  const call = callSchema.safeParse(node);

  return call.success && isObjectAssign(call.data.callee)
    ? call.data.arguments.flatMap(entriesOf)
    : [];
}

function isObjectAssign(callee: unknown): boolean {
  const member = memberSchema.safeParse(callee);

  return (
    member.success &&
    member.data.property.name === "assign" &&
    identifierSchema.safeParse(member.data.object).data?.name === "Object"
  );
}

/** The flattened elements that can end up as the child, stopping at the first real component. */
function flattenedChildren(node: unknown): unknown[] {
  const conditional = conditionalSchema.safeParse(node);
  if (conditional.success) {
    return [conditional.data.consequent, conditional.data.alternate].flatMap(flattenedChildren);
  }
  const logical = logicalSchema.safeParse(node);
  if (logical.success) {
    const { operator, left, right } = logical.data;

    return (operator === "&&" ? [right] : [left, right]).flatMap(flattenedChildren);
  }
  const array = arraySchema.safeParse(node);
  if (array.success) {
    return array.data.elements.flatMap(flattenedChildren);
  }
  // A compiled JSX element: `jsx(Component, props)`.
  const element = callSchema.safeParse(node);
  if (!element.success) {
    return [];
  }
  const [component, props] = element.data.arguments;
  if (FLATTENED_COMPONENT.test(identifierSchema.safeParse(component).data?.name ?? "")) {
    return [node];
  }

  return memberSchema.safeParse(component).data?.property.name === "Fragment"
    ? flattenedChildren(propsOf(props).get("children"))
    : [];
}
