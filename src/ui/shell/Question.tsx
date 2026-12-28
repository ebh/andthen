import { useRef } from "react";
import {
  AlertDialog,
  Button,
  XStack,
  YStack,
  isWeb,
  type ButtonProps,
  type TamaguiElement,
} from "tamagui";

import { useIgnoreEarlyPress } from "../../client/hooks/useIgnoreEarlyPress";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { focusInPlace } from "../../client/platform/platformFocus";
import { primaryButton, secondaryButton } from "./buttonStyles";
import { sectionTitleStyle } from "./textStyles";

interface QuestionProps {
  open: boolean;
  title: string;
  /** What agreeing does. The platform's own alert reads it as one string. */
  description: string;
  agree: string;
  destructive: boolean;
  /** Where focus goes once it closes, such as the button that asked. Null leaves focus alone. */
  returnFocusTo: () => TamaguiElement | null;
  onAgree: () => void;
  onCancel: () => void;
}

/** Must sit outside a sheet: the web sheet makes everything outside itself inert (#365). */
export function Question(props: QuestionProps) {
  const { open, title, description, agree, destructive, returnFocusTo, onAgree, onCancel } = props;
  // The store apps' alert reads "Destructive" for a red button and "Action" for a plain one.
  const agreed = useRef(false);
  const Agree = destructive ? AlertDialog.Destructive : AlertDialog.Action;
  const layout = buttonLayout(useStoryLayout().kind === "phone");

  return (
    <AlertDialog
      native
      open={open}
      onOpenChange={(next) => {
        if (!next && !agreed.current) {
          onCancel();
        }
        agreed.current = false;
      }}
    >
      {/* The store apps' native alert renders only through its trigger and throws without one. */}
      <AlertDialog.Trigger asChild>
        <YStack position="absolute" />
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay theme="scrim" opacity={0.55} />
        <AlertDialog.Content
          theme="level2"
          gap={6}
          p={22}
          maxW="narrow"
          mx="5"
          rounded={14}
          onCloseAutoFocus={(event) => {
            const next = returnFocusTo();
            if (next !== null) {
              event.cancel();
              focusInPlace(next);
            }
          }}
        >
          <AlertDialog.Title {...sectionTitleStyle}>{title}</AlertDialog.Title>
          <AlertDialog.Description fontSize={15} lineHeight="21px">
            {description}
          </AlertDialog.Description>
          <XStack flexWrap="wrap" justify="flex-end" gap={10} mt={12}>
            <AlertDialog.Cancel asChild aria-label="Cancel">
              <AnswerButton {...secondaryButton} {...layout}>
                Cancel
              </AnswerButton>
            </AlertDialog.Cancel>
            <Agree
              asChild
              aria-label={agree}
              onPress={() => {
                agreed.current = true;
                onAgree();
              }}
            >
              <AnswerButton
                {...primaryButton}
                {...layout}
                {...(destructive && isWeb && { bg: "error hover:error press:error focus:error" })}
              >
                {agree}
              </AnswerButton>
            </Agree>
          </XStack>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog>
  );
}

/**
 * Its own component so that the wait starts as the question opens: a second press on the button
 * that asked can land on either answer.
 */
function AnswerButton({ onPress, ...props }: ButtonProps) {
  const ignoreEarly = useIgnoreEarlyPress();

  return (
    <Button
      {...props}
      onPress={ignoreEarly((event) => {
        onPress?.(event);
      })}
    />
  );
}

/**
 * Side by side on a phone, and equal where both labels fit in half. Labels too long to share a
 * line take a row each, Cancel first. On a tablet or a desk each is as wide as its words.
 */
function buttonLayout(phone: boolean) {
  return {
    ...(phone && ({ flex: 1, flexBasis: 0 } as const)),
    minW: "max-content",
    textProps: { fontWeight: "600", textAlign: "center" },
  } as const;
}
