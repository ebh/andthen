import { useState } from "react";
import type { LayoutChangeEvent } from "react-native";

/**
 * Spread onto a box around a button's label, to keep the button its width while the label says it
 * is busy. A shorter label would otherwise move what sits beside the button.
 */
export function useHeldLabelWidth(busy: boolean) {
  const [width, setWidth] = useState(0);

  return {
    minW: busy ? width : 0,
    onLayout: (event: LayoutChangeEvent): void => {
      if (!busy) {
        setWidth(event.nativeEvent.layout.width);
      }
    },
  };
}
