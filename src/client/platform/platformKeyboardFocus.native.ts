/** The store apps have no keyboard focus ring to tell from a press: react-native 0.88's `HTMLElement` has no `matches`. */
export function isKeyboardFocus(): boolean {
  return false;
}
