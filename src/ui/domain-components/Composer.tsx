import type { ReactNode, Ref } from "react";
import type { TextInputInstance } from "react-native";
import { XStack, YStack, isWeb, type TamaguiElement } from "tamagui";

import { draftKeyAction } from "../../client/logic/draftKeys";
import type { Writing } from "../../client/hooks/useWriting";
import { NewParagraph } from "./NewParagraph";
import { WritingField } from "./WritingField";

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
  refusalId?: string;
  /** What says why the passage was refused, where that goes under the field. */
  refusal: ReactNode;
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
  refusalId,
  refusal,
  onFocus,
  onBlur,
  onAdd,
  onCaretLine,
  onType,
  offersParagraph,
  children,
}: ComposerProps) {
  const { draft, startsParagraph, setStartsParagraph, suggestionUnchanged } = writing;

  const change = (text: string): boolean => {
    // A store app cannot stop Return from reaching the field, so it arrives as a line at the start.
    const startsNewParagraph = !isWeb && text === `\n${draft}` && !startsParagraph;
    if (startsNewParagraph) {
      setStartsParagraph(true);
    } else {
      writing.edit(text);
    }
    onType();

    return !startsNewParagraph;
  };

  const press = (event: unknown, caret: number): boolean => {
    const action = draftKeyAction(event, {
      caretAtStart: caretIsAtStart(event, caret),
      startsParagraph,
      suggestionUnchanged,
    });
    if (action === null) {
      return false;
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

    return true;
  };

  return (
    <YStack
      ref={areaRef}
      w="100%"
      mt={startsParagraph ? PARAGRAPH_GAP : 0}
      {...(isWeb && { onBlur: onAreaBlur })}
    >
      <WritingField
        label="Your passage"
        placeholder="And then…"
        value={draft}
        onChange={change}
        wide={wide}
        fieldRef={fieldRef}
        placeRef={placeRef}
        caretRef={caretRef}
        lengthLabelId={lengthLabelId}
        {...(refusalId !== undefined && { refusalId })}
        onFocus={onFocus}
        onBlur={onBlur}
        onCaretLine={onCaretLine}
        onKey={press}
      />
      {refusal}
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
