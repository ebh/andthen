import type { StoryLayoutKind } from "./storyLayout";

export type Dock =
  | { type: "empty" }
  | { type: "author" }
  | { type: "write"; author: boolean }
  | { type: "arrived" }
  | { type: "go"; label: string };

export interface DockFacts {
  layout: StoryLayoutKind;
  keyboardUp: boolean;
  passagePicked: boolean;
  composing: boolean;
  fieldFocused: boolean;
  idle: boolean;
  fieldBelowScreen: boolean;
  arrived: boolean;
  myTurn: boolean;
  hasDraft: boolean;
  sendFailed: boolean;
}

export function toolsInPage(layout: StoryLayoutKind, keyboardUp: boolean): boolean {
  return layout === "desk" || (layout === "pad" && !keyboardUp);
}

export function storyDock(facts: DockFacts): Dock {
  const phone = facts.layout === "phone";
  const { fieldFocused, fieldBelowScreen } = facts;
  if (facts.passagePicked && phone) {
    return fieldFocused ? { type: "write", author: true } : { type: "author" };
  }

  const inBar = facts.composing && !toolsInPage(facts.layout, facts.keyboardUp);
  if (inBar && !facts.idle && (!fieldBelowScreen || fieldFocused)) {
    return { type: "write", author: false };
  }
  if (facts.arrived) {
    return { type: "arrived" };
  }
  if (facts.myTurn && (phone || fieldBelowScreen)) {
    return { type: "go", label: goLabel(facts) };
  }

  return { type: "empty" };
}

function goLabel({ sendFailed, hasDraft }: DockFacts): string {
  if (sendFailed) {
    return "Not added yet. Back to your passage";
  }

  return hasDraft ? "Back to your passage" : "Write your passage";
}
