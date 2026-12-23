interface Measurable {
  getBoundingClientRect: () => { top: number; height: number };
}

export function topWithin(target: unknown, container: unknown): number | null {
  return isMeasurable(target) && isMeasurable(container)
    ? target.getBoundingClientRect().top - container.getBoundingClientRect().top
    : null;
}

export function heightOf(target: unknown): number {
  return isMeasurable(target) ? target.getBoundingClientRect().height : 0;
}

// A browser's elements have it, and so do React Native's.
function isMeasurable(target: unknown): target is Measurable {
  return (
    typeof target === "object" &&
    target !== null &&
    "getBoundingClientRect" in target &&
    typeof target.getBoundingClientRect === "function"
  );
}
