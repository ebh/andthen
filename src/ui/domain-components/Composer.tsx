import { useId, useState, type ReactNode, type Ref } from "react";
import type { TextInputInstance } from "react-native";
import {
  Label,
  Paragraph,
  VisuallyHidden,
  XStack,
  YStack,
  isWeb,
  type TamaguiElement,
} from "tamagui";

import { caretInNewText } from "../../client/logic/caretInNewText";
import { textToCaretWordEnd } from "../../client/logic/caretWord";
import { draftKeyAction } from "../../client/logic/draftKeys";
import { useStore } from "../../client/hooks/useStore";
import { focusedCaret } from "../../client/platform/platformCaret";
import type { Writing } from "../../client/hooks/useWriting";
import { MAX_PASSAGE_LENGTH } from "../../shared/validation";
import { NewParagraph } from "./NewParagraph";
import { PassageField } from "./PassageField";

interface ComposerProps {
  writing: Writing;
  wide: boolean;
  areaRef: Ref<TamaguiElement>;
  /** Hears focus leaving the field, or a tool that sits in the page. */
  onAreaBlur: (event: unknown) => void;
  fieldRef: Ref<TextInputInstance>;
  placeRef: (node: unknown) => void;
  caretRef: (node: unknown) => void;
  lengthLabelId: string;
  onFocus: () => void;
  onBlur: () => void;
  onAdd: () => void;
  onCaretLine: (bottom: number) => void;
  onType: () => void;
  offersParagraph: boolean;
  children: ReactNode;
}

const PARAGRAPH_GAP = 32;

export function Composer({
  writing,
  wide,
  areaRef,
  onAreaBlur,
  fieldRef,
  placeRef,
  caretRef,
  lengthLabelId,
  onFocus,
  onBlur,
  onAdd,
  onCaretLine,
  onType,
  offersParagraph,
  children,
}: ComposerProps) {
  const { draft, startsParagraph, setStartsParagraph, suggestionUnchanged } = writing;
  const fieldId = useId();
  const [reported, setReported] = useState({ draft, caret: draft.length });
  const [caretLineBottom, setCaretLineBottom] = useState(0);
  if (reported.draft !== draft) {
    setReported({ draft, caret: caretInNewText(reported, draft) });
  }
  const caret = useStore(focusedCaret) ?? reported.caret;

  const change = (text: string): void => {
    // A store app cannot stop Return from reaching the field, so it arrives as a line at the start.
    if (!isWeb && text === `\n${draft}` && !startsParagraph) {
      setStartsParagraph(true);
    } else {
      writing.edit(text);
      setReported((last) => ({ ...last, draft: text }));
    }
    onType();
  };

  const press = (event: unknown): void => {
    const action = draftKeyAction(event, {
      caretAtStart: caretIsAtStart(event, caret),
      startsParagraph,
      suggestionUnchanged,
    });
    if (action === null) {
      return;
    }

    if (isCancellable(event)) {
      event.preventDefault();
    }
    if (action === "add") {
      onAdd();
    } else if (action === "restore") {
      writing.restore();
    } else {
      setStartsParagraph(action === "start-paragraph");
    }
    if (action !== "add") {
      onType();
    }
  };

  return (
    <YStack
      ref={areaRef}
      w="100%"
      mt={startsParagraph ? PARAGRAPH_GAP : 0}
      {...(isWeb && { onBlur: onAreaBlur })}
    >
      <VisuallyHidden aria-hidden>
        <Label htmlFor={fieldId}>Your passage</Label>
      </VisuallyHidden>
      <YStack ref={placeRef} position="relative">
        <PassageField
          id={fieldId}
          label="Your passage"
          value={draft}
          onChange={change}
          fieldRef={fieldRef}
          describedBy={lengthLabelId}
          invalid={writing.length > MAX_PASSAGE_LENGTH}
          bare
          wide={wide}
          placeholder="And then…"
          onFocus={onFocus}
          onBlur={onBlur}
          onCaretMove={(position) => {
            setReported((last) => ({ ...last, caret: position }));
          }}
          minHeight={caretLineBottom}
          onKey={press}
        />
        {/* No platform says where a caret is drawn, so the text up to it is laid out again to find its line. */}
        <YStack
          ref={caretRef}
          aria-hidden
          position="absolute"
          t={0}
          l={0}
          r={0}
          opacity={0}
          pointerEvents="none"
          onLayout={(event) => {
            const { height } = event.nativeEvent.layout;
            setCaretLineBottom(height);
            onCaretLine(height);
          }}
        >
          <Paragraph
            fontFamily="story"
            fontSize={wide ? 24 : 20}
            lineHeight={wide ? "36px" : "32px"}
            whiteSpace="pre-wrap"
          >
            {`${textToCaretWordEnd(draft, caret)}\u200B`}
          </Paragraph>
        </YStack>
      </YStack>
      {offersParagraph && (
        <XStack mt={4}>
          <NewParagraph look="words" checked={startsParagraph} onChange={setStartsParagraph} />
        </XStack>
      )}
      {children}
    </YStack>
  );
}

// A browser's field says where its caret is; a store app's says so only when it moves.
function caretIsAtStart(event: unknown, caret: number): boolean {
  if (event instanceof Object && "target" in event && isTextArea(event.target)) {
    return event.target.selectionStart === 0 && event.target.selectionEnd === 0;
  }

  return caret === 0;
}

function isTextArea(target: unknown): target is HTMLTextAreaElement {
  return isWeb && target instanceof HTMLTextAreaElement;
}

function isCancellable(event: unknown): event is { preventDefault: () => void } {
  return (
    event instanceof Object &&
    "preventDefault" in event &&
    typeof event.preventDefault === "function"
  );
}
