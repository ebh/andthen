// PROTOTYPE (#318), throwaway: three layouts for writing a passage at the end of the story,
// chosen with `?variant=a|b|c` on the story page. Question: where do the length line, "Suggest"
// and "Add to the story" sit, and does the field read as the end of the story?
// Not tested, not for main. Lives on a throwaway branch.
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Ref } from "react";
import { useEffect } from "react";
import { KeyboardAvoidingView, Platform } from "react-native";
import type { TextInputInstance } from "react-native";
import { Button, Label, Paragraph, TextArea, VisuallyHidden, XStack, YStack } from "tamagui";

import { MAX_PASSAGE_LENGTH, passageLength, validatePassage } from "../../shared/validation";

export const VARIANTS = ["a", "b", "c"] as const;
export type Variant = (typeof VARIANTS)[number];
const NAMES: Record<Variant, string> = {
  a: "Bar: line on a floating bar",
  b: "Line under the text",
  c: "Calm: line only near the limit",
};

export function useVariant(): Variant | null {
  const { variant } = useLocalSearchParams<{ variant?: string }>();
  return VARIANTS.find((v) => v === variant) ?? null;
}

export interface ProtoProps {
  variant: Variant;
  draft: string;
  onEdit: (text: string) => void;
  onSubmit: () => void;
  sending: boolean;
  fieldRef: Ref<TextInputInstance>;
  onSuggest: () => void;
  suggesting: boolean;
  error: string | null;
}

function measure(draft: string) {
  const length = passageLength(draft);
  const over = length - MAX_PASSAGE_LENGTH;
  const fill = Math.min(1, length / MAX_PASSAGE_LENGTH);
  return {
    length,
    over,
    fill,
    tooLong: over > 0,
    ready: validatePassage(draft).ok,
    label: over > 0 ? `${over.toString()} over` : `${(-over).toString()} left`,
  };
}

/** A thin line that fills as you write and turns red past the limit. */
function LengthLine({ fill, tooLong }: { fill: number; tooLong: boolean }) {
  return (
    <YStack h={2} bg="border-color" w="100%" aria-hidden>
      <YStack h="100%" bg={tooLong ? "error" : "primary"} w={`${(fill * 100).toString()}%`} />
    </YStack>
  );
}

/** The editor sits in the story's flow, after the last passage: no box, no visible label. */
export function ProtoEditor(props: ProtoProps) {
  const m = measure(props.draft);
  const lines = props.draft.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 28)), 0);
  const height = Math.max(3, lines + 1) * 32;
  return (
    <YStack gap="2">
      <VisuallyHidden>
        <Label htmlFor="proto-field">Your passage</Label>
      </VisuallyHidden>
      <TextArea
        ref={props.fieldRef}
        id="proto-field"
        aria-label="Your passage"
        aria-invalid={m.tooLong}
        fontFamily="story"
        size="xl"
        borderWidth="0 focus:0"
        bg="transparent focus:transparent"
        p="0"
        style={{ height, outlineWidth: 0 }}
        scrollEnabled={false}
        placeholder="And then…"
        value={props.draft}
        onChangeText={props.onEdit}
        
      />
      {props.variant === "b" && (
        <YStack gap="2">
          <LengthLine fill={m.fill} tooLong={m.tooLong} />
          <XStack justify="space-between" items="center">
            <Button size="xl" variant="quiet" disabled={props.suggesting} onPress={props.onSuggest}>
              {props.suggesting ? "Getting suggestions…" : "Suggest"}
            </Button>
            <Paragraph color={m.tooLong ? "error" : "muted"}>{m.label}</Paragraph>
          </XStack>
        </YStack>
      )}
      <Paragraph role="alert" minH="6" color="error">
        {props.error}
      </Paragraph>
    </YStack>
  );
}

/** Floats above the keyboard. */
export function ProtoBar(props: ProtoProps) {
  const m = measure(props.draft);
  const add = (
    <Button
      size="xl"
      theme="brand"
      disabled={!m.ready || m.tooLong || props.sending}
      onPress={props.onSubmit}
      grow={1}
    >
      {props.sending ? "Adding…" : "Add to the story"}
    </Button>
  );

  return (
    <KeyboardAvoidingView
      behavior="padding"
      pointerEvents="box-none"
      style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
    >
      <YStack pointerEvents="box-none" items="center">
        <YStack w="100%" maxW="story" bg="background" borderTopWidth={1} borderColor="border-color">
          {props.variant === "a" && (
            <>
              <LengthLine fill={m.fill} tooLong={m.tooLong} />
              <YStack p="3" gap="2">
                <Paragraph color={m.tooLong ? "error" : "muted"}>{m.label}</Paragraph>
                <XStack gap="3">
                  <Button size="xl" variant="quiet" disabled={props.suggesting} onPress={props.onSuggest}>
                    {props.suggesting ? "Getting…" : "Suggest"}
                  </Button>
                  {add}
                </XStack>
              </YStack>
            </>
          )}
          {props.variant === "b" && <XStack p="3">{add}</XStack>}
          {props.variant === "c" && (
            <YStack p="3" gap="2">
              {m.fill > 0.8 && (
                <>
                  <LengthLine fill={m.fill} tooLong={m.tooLong} />
                  <Paragraph color={m.tooLong ? "error" : "muted"}>{m.label}</Paragraph>
                </>
              )}
              <XStack gap="3">
                <Button size="xl" variant="outlined" disabled={props.suggesting} onPress={props.onSuggest}>
                  {props.suggesting ? "Getting…" : "Suggest"}
                </Button>
                {add}
              </XStack>
            </YStack>
          )}
        </YStack>
      </YStack>
    </KeyboardAvoidingView>
  );
}

/** The floating switcher. */
export function VariantSwitcher({ current }: { current: Variant }) {
  const router = useRouter();
  const go = (step: number): void => {
    const next = VARIANTS[(VARIANTS.indexOf(current) + step + VARIANTS.length) % VARIANTS.length];
    router.setParams({ variant: next });
  };
  useEffect(() => {
    if (Platform.OS !== "web") {
      return undefined;
    }
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target;
      if (target instanceof HTMLElement && ["TEXTAREA", "INPUT"].includes(target.tagName)) {
        return;
      }
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  });
  return (
    <XStack
      position="absolute"
      t="2"
      self="center"
      bg="color"
      rounded="5"
      px="3"
      items="center"
      gap="2"
      pointerEvents="auto"
      z={100}
    >
      <Button size="sm" onPress={() => { go(-1); }}>‹</Button>
      <Paragraph color="background">{current.toUpperCase()} · {NAMES[current]}</Paragraph>
      <Button size="sm" onPress={() => { go(1); }}>›</Button>
    </XStack>
  );
}
