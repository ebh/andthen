import { useIsFocused } from "expo-router";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { ScrollView, isWeb } from "tamagui";

import type { ScrollPosition } from "../../client/logic/barHiding";
import type { PageScroller } from "../../client/services/pageScroller";
import { createReturnScroll } from "../../client/services/returnScroll";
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
  /** Where the page opens, for one that its reader is coming back to. */
  startAt?: number;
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
  startAt = 0,
  scroller,
  ownsInsets = false,
  scrollsUnderHeader = false,
}: PageScrollProps) {
  const isFocused = useIsFocused();
  const pageScroll = useRef<unknown>(null);
  const [wayBack] = useState(() => createReturnScroll(startAt));
  const position = useRef<ScrollPosition>({
    y: startAt,
    viewportHeight: 0,
    contentHeight: 0,
  });

  const report = (change: Partial<ScrollPosition>): void => {
    position.current = { ...position.current, ...change };
    scroller?.moved(change);
    onScrollPosition?.(position.current);
  };

  const view = useRef<ScrollView>(null);
  const jumpTo = (y: number): void => {
    view.current?.scrollTo({ y, animated: false });
  };
  const resumeWayBack = (): void => {
    const { viewportHeight, contentHeight } = position.current;
    // Either can be reported first.
    if (viewportHeight > 0 && contentHeight > 0) {
      wayBack.sized(contentHeight - viewportHeight, jumpTo);
    }
  };

  const grabbed = (): void => {
    wayBack.stop();
    scroller?.grabbed();
  };

  return (
    <PageScrollContext value={pageScroll}>
      <ScrollView
        ref={(node) => {
          pageScroll.current = node;
          view.current = node;
          scroller?.attach(node);
          wayBack.attach(jumpTo);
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
        onTouchStart={wayBack.stop}
        {...(isWeb && {
          onWheel: grabbed,
          onTouchMove: grabbed,
          onKeyDown: wayBack.stop,
          onPointerDown: wayBack.stop,
        })}
        onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
          // A browser reports the last scroll a moment late, and a page that has gone is at 0.
          if (view.current === null) {
            return;
          }

          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          if (wayBack.isReaders(contentOffset.y, contentSize.height - layoutMeasurement.height)) {
            report({ y: contentOffset.y });
          }
        }}
        onLayout={(event: LayoutChangeEvent) => {
          report({ viewportHeight: event.nativeEvent.layout.height });
          resumeWayBack();
        }}
        onContentSizeChange={(_width, height) => {
          report({ contentHeight: height });
          resumeWayBack();
        }}
      >
        {children}
      </ScrollView>
    </PageScrollContext>
  );
}
