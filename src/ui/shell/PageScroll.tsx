import { useIsFocused } from "expo-router";
import type { ReactNode } from "react";
import { useRef } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { ScrollView, isWeb } from "tamagui";

import type { ScrollPosition } from "../../client/logic/barHiding";
import type { PageScroller } from "../../client/services/pageScroller";
import { PageScrollContext } from "./PageScrollContext";

/**
 * The scrolling root of every page. A page scrolls itself, because the iOS native stack's large
 * title collapses only when the screen's own scroll view is its first child. `flexGrow` lets a
 * short page fill the height; a page root must use `grow={1}`, because `flex={1}` has a zero
 * basis and is clamped to the screen height while its content overflows.
 *
 * On iOS, `contentInsetAdjustmentBehavior` clears the header and the safe area,
 * `automaticallyAdjustKeyboardInsets` leaves room under the page for the keyboard, and
 * `keyboardShouldPersistTaps="handled"` lets the first tap on a button land with the keyboard up
 * instead of only closing it. `keyboardDismissMode="interactive"` lets a drag down the page close the
 * keyboard. The web ignores all four. The keyboard inset is set only while the page is the focused
 * screen: a page under another screen takes the keyboard's inset too, and stays scrolled when the
 * screen above it closes. A form scrolls itself clear of the
 * keyboard through `PageScrollContext`. Android is not covered.
 *
 * A page that `ownsInsets` leaves room for the header, the safe area and the keyboard itself.
 */
interface PageScrollProps {
  children: ReactNode;
  onScrollPosition?: (position: ScrollPosition) => void;
  scroller?: PageScroller;
  ownsInsets?: boolean;
  /**
   * Lets a scroll the page asks for go above the content, under a see-through header. iOS otherwise
   * stops it at the content's start, which is a header's height short of the page's top.
   */
  scrollsUnderHeader?: boolean;
}

export function PageScroll({
  children,
  onScrollPosition,
  scroller,
  ownsInsets = false,
  scrollsUnderHeader = false,
}: PageScrollProps) {
  const isFocused = useIsFocused();
  const pageScroll = useRef<unknown>(null);
  const position = useRef<ScrollPosition>({ y: 0, viewportHeight: 0, contentHeight: 0 });

  const report = (change: Partial<ScrollPosition>): void => {
    position.current = { ...position.current, ...change };
    scroller?.moved(change);
    onScrollPosition?.(position.current);
  };

  const grabbed = (): void => {
    scroller?.grabbed();
  };

  return (
    <PageScrollContext value={pageScroll}>
      <ScrollView
        ref={(node) => {
          pageScroll.current = node;
          scroller?.attach(node);
        }}
        flex={1}
        // A click on the page then leaves focus on it, so it hears the keys that follow.
        {...(isWeb && scroller !== undefined && { tabIndex: -1, outlineStyle: "none" })}
        contentContainerStyle={{ flexGrow: 1 }}
        contentInsetAdjustmentBehavior={ownsInsets ? "never" : "automatic"}
        automaticallyAdjustKeyboardInsets={isFocused && !ownsInsets}
        keyboardShouldPersistTaps="handled"
        {...(scrollsUnderHeader && { scrollToOverflowEnabled: true })}
        keyboardDismissMode="interactive"
        scrollEventThrottle={16}
        onScrollBeginDrag={grabbed}
        {...(isWeb && { onWheel: grabbed, onTouchMove: grabbed })}
        onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
          report({ y: event.nativeEvent.contentOffset.y });
        }}
        onLayout={(event: LayoutChangeEvent) => {
          report({ viewportHeight: event.nativeEvent.layout.height });
        }}
        onContentSizeChange={(_width, height) => {
          report({ contentHeight: height });
        }}
      >
        {children}
      </ScrollView>
    </PageScrollContext>
  );
}
