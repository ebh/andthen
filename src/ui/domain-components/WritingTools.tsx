import { useState, type ReactNode } from "react";
import { Button, Paragraph, XStack, YStack, isWeb } from "tamagui";

import type { StoryLayout } from "../../client/logic/storyLayout";
import { lengthLabel, passageLengthView } from "../../client/logic/passageLength";
import type { Writing } from "../../client/hooks/useWriting";
import {
  buttonTextStyle,
  notReadyButton,
  primaryButton,
  quietButton,
  keepsFieldFocus,
} from "../shell/buttonStyles";
import { SuggestSign } from "../shell/SuggestSign";
import { LengthBar } from "./LengthBar";
import { NewParagraph } from "./NewParagraph";
import { TermsChangedButton } from "./TermsChangedAction";

interface WritingToolsProps {
  writing: Writing;
  layout: StoryLayout;
  place: "page" | "bar";
  lengthLabelId: string;
  addButtonId: string;
  idle: boolean;
  notes: ReactNode;
  suggesting: boolean;
  onSuggest: () => void;
  onWrite: () => void;
  /** Undefined once the terms have changed under this build: the way to a newer one takes its place. */
  onAdd: (() => void) | undefined;
}

const ONE_ROW_ON_A_PHONE = { maxFontSizeMultiplier: 1.2 } as const;
const COUNT_TAKES_ALL_ROOM = 1000;
const ONE_ROW_ON_A_TABLET = { maxFontSizeMultiplier: 1.6 } as const;

export function WritingTools(props: WritingToolsProps) {
  const { writing, layout, place, lengthLabelId, notes, onSuggest, onAdd } = props;
  const { addButtonId } = props;
  const { length, myTurn, sending, ready, startsParagraph, setStartsParagraph } = writing;
  const phone = layout.kind === "phone";
  const desk = layout.kind === "desk";
  const [labelWidth, setLabelWidth] = useState(0);
  const { over } = passageLengthView(length);
  const oneRow = phone ? ONE_ROW_ON_A_PHONE : ONE_ROW_ON_A_TABLET;
  const gap = phone ? (layout.barRoom === "full" ? 6 : 2) : 10;
  const stretch = !phone && layout.largeText ? 1 : 0;

  if (props.idle) {
    return (
      <XStack pt={10}>
        <Button {...primaryButton} grow={stretch} onPress={props.onWrite}>
          Write your passage
        </Button>
      </XStack>
    );
  }

  const add =
    onAdd === undefined ? (
      <YStack key="add" grow={phone ? 1 : stretch} shrink={0} maxW="100%" gap="2">
        <TermsChangedButton />
      </YStack>
    ) : (
      <Button
        key="add"
        id={addButtonId}
        {...(ready || sending ? primaryButton : notReadyButton)}
        px={phone ? (isWeb ? 13 : 15) : 20}
        // On a line of its own it fills the line. Beside the count, the count takes the room.
        grow={phone ? 1 : stretch}
        shrink={0}
        aria-busy={sending}
        onPress={onAdd}
        {...keepsFieldFocus}
      >
        <YStack
          items="center"
          // "Adding…" is shorter, and the button would shrink under the pointer that pressed it.
          minW={sending ? labelWidth : 0}
          onLayout={(event) => {
            if (!sending) {
              setLabelWidth(event.nativeEvent.layout.width);
            }
          }}
        >
          <Button.Text
            {...oneRow}
            {...buttonTextStyle}
            color={ready || sending ? "on-primary" : "muted"}
          >
            {sending ? "Adding…" : "Add to the story"}
          </Button.Text>
        </YStack>
      </Button>
    );
  const suggest = myTurn && (
    <Button
      key="suggest"
      {...quietButton}
      px={phone ? 10 : 16}
      ml={phone || desk ? 0 : -16}
      grow={stretch}
      shrink={0}
      disabled={sending}
      aria-busy={props.suggesting}
      aria-label="Suggest"
      onPress={onSuggest}
      {...keepsFieldFocus}
    >
      {phone && (layout.largeText || layout.narrowPhone) ? (
        <SuggestSign />
      ) : (
        <Button.Text {...oneRow} {...buttonTextStyle} color="primary">
          Suggest
        </Button.Text>
      )}
    </Button>
  );
  const count = (
    <Paragraph
      key="count"
      id={lengthLabelId}
      // A count cut short reads as another number.
      {...(stretch === 1
        ? { shrink: 0 }
        : phone
          ? { grow: COUNT_TAKES_ALL_ROOM, shrink: 0 }
          : { flex: 1 })}
      text="right"
      numberOfLines={1}
      fontSize={15}
      lineHeight="18px"
      {...oneRow}
      color={over ? "error" : "muted"}
      fontWeight={over ? "600" : "400"}
    >
      {lengthLabel(length, !phone && !layout.largeText)}
    </Paragraph>
  );

  return (
    <YStack pt={place === "page" ? 10 : 0}>
      {place === "page" && notes}
      <LengthBar length={length} phone={phone} gapBelow={place === "page" ? 12 : over ? 8 : 10} />
      {place === "bar" && <YStack px={phone ? 10 : 0}>{notes}</YStack>}
      <XStack
        items="center"
        gap={gap}
        rowGap={6}
        flexWrap={phone || stretch === 1 || onAdd === undefined ? "wrap" : "nowrap"}
      >
        {desk && add}
        {suggest}
        {myTurn && !phone && place === "bar" && (
          <NewParagraph
            look="words"
            checked={startsParagraph}
            onChange={setStartsParagraph}
            largestTextScale={ONE_ROW_ON_A_TABLET.maxFontSizeMultiplier}
          />
        )}
        {count}
        {myTurn && phone && (
          <NewParagraph
            look={length === 0 && layout.barRoom !== "least" ? "captioned-sign" : "sign"}
            checked={startsParagraph}
            onChange={setStartsParagraph}
          />
        )}
        {desk && ready && onAdd !== undefined && (
          <Paragraph
            aria-hidden
            display="flex touchable:none"
            color="muted"
            fontSize={14}
            lineHeight="18px"
          >
            ⌘↵
          </Paragraph>
        )}
        {!desk && add}
      </XStack>
    </YStack>
  );
}
