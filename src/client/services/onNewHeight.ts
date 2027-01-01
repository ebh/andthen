/**
 * An `onLayout` that calls `changed` only for a new height. On the web a layout is also reported as
 * the page scrolls, which must not pull the reader back to the field.
 */
export function onNewHeight(changed: () => void) {
  let last = 0;

  return ({ nativeEvent }: { nativeEvent: { layout: { height: number } } }): void => {
    const { height } = nativeEvent.layout;
    if (height !== last) {
      last = height;
      changed();
    }
  };
}
