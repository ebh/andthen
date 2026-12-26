import {
  Button,
  Group,
  HStack,
  Host,
  Image,
  List,
  ProgressView,
  Section,
  Spacer,
  Text,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import {
  Animation,
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityLabel,
  animation,
  buttonStyle,
  contentShape,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  hidden,
  listRowBackground,
  listSectionMargins,
  listStyle,
  multilineTextAlignment,
  onGeometryChange,
  padding,
  scrollContentBackground,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import { useState, type ReactNode } from "react";
import { Linking, useWindowDimensions } from "react-native";
import { Theme, useTheme } from "tamagui";

import { useStore } from "../../client/hooks/useStore";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { notesText, type SettingsGroupContent } from "../../client/logic/settingsGroup";
import { STORY_COLUMN } from "../../client/logic/storyLayout";
import { announce } from "../../client/platform/platformAnnounce";
import { openLegalPage } from "../../client/platform/platformLegalPage";
import { reduceMotion } from "../../client/services/reduceMotion";
import type { LegalDocumentId } from "../../shared/legalDocuments";
import { legalPageAddress } from "./legalPageAddress";
import { PageBar } from "./PageBar";
import type { SettingsGroupProps } from "./SettingsPage";

const NOTHING_ELSE: NonNullable<SettingsGroupProps["roomFor"]> = [];
const EDGE = 16;
const PROBLEM_GAP = 6;
/** Makes a line of text 44 points tall to press. */
const FINGER_ROOM = 11;
// Inside a button several lines are centred unless told not to be.
const ROW_TEXT = [font({ textStyle: "body" }), multilineTextAlignment("leading")];
const NOTE_FONT = font({ textStyle: "footnote" });

/** The settings as the system's own inset grouped list, which scrolls itself under the header. */
export function SettingsPage({ children }: { children: ReactNode }) {
  const wide = useStoryLayout().kind !== "phone";

  return (
    <>
      <Theme name="level2">
        <SettingsList>{children}</SettingsList>
      </Theme>
      <PageBar hidden={false} wide={wide} title="Settings">
        {null}
      </PageBar>
    </>
  );
}

function SettingsList({ children }: { children: ReactNode }) {
  const theme = useTheme();

  return (
    <Host style={FILL} seedColor={theme.primary.val}>
      <List modifiers={[listStyle("insetGrouped"), scrollContentBackground("hidden")]}>
        {children}
      </List>
    </Host>
  );
}

const FILL = { flex: 1 } as const;

export function SettingsGroup({
  title,
  content,
  roomFor = NOTHING_ELSE,
  onAction,
  children,
}: SettingsGroupProps) {
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const still = useStore(reduceMotion);
  const side = Math.max(EDGE, (width - STORY_COLUMN) / 2);
  const muted = foregroundStyle(theme.muted.val);

  // SwiftUI animates what changes along with a number, so each change of the content gets the next one.
  const said = JSON.stringify(content);
  const [change, setChange] = useState({ said, count: 0 });
  if (change.said !== said) {
    setChange({ said, count: change.count + 1 });
  }

  // What is under the row makes up for a row that is shorter than the tallest state's, so that nothing
  // below the group moves as one state takes the place of another.
  const [heights, setHeights] = useState<{ [key: string]: number }>({});
  const size = [width, fontScale].join(" ");
  const rowKey = `${size} ${content === undefined ? "" : rowWords(content)}`;
  const tallest = heights[size];
  const row = heights[rowKey];
  const holdsRoom = content !== undefined && roomFor.length > 0;
  const measured = tallest !== undefined && row !== undefined ? tallest - row : null;
  // A row not measured yet keeps the last one's room, because letting go of it would move what is below.
  const [lastRoom, setLastRoom] = useState<number | null>(null);
  if (measured !== null && measured !== lastRoom) {
    setLastRoom(measured);
  }
  const room = holdsRoom ? (measured ?? lastRoom) : null;
  const measure = (key: string) =>
    onGeometryChange(({ height }) => {
      setHeights((known) => ({ ...known, [key]: height }));
    });

  const act = (): void => {
    void (async () => {
      const outcome = (await onAction?.()) ?? null;
      if (outcome !== null) {
        announce(outcome);
      }
    })();
  };

  return (
    <Section
      modifiers={[
        listSectionMargins({ edges: "horizontal", length: side }),
        ...(still ? [] : [animation(Animation.default, change.count)]),
      ]}
      header={<Text modifiers={[muted, accessibilityAddTraits(["isHeader"])]}>{title}</Text>}
      {...(content !== undefined && {
        footer: (
          <ZStack
            alignment="topLeading"
            modifiers={[
              frame({
                maxWidth: Infinity,
                alignment: "topLeading",
                ...(room !== null && { minHeight: room }),
              }),
            ]}
          >
            <Footer content={content} onPress={act} />
            {/* Gone once measured, because it would tell of its place on every frame of a scroll. */}
            {holdsRoom && measured === null && (
              <ZStack modifiers={[frame({ height: 0, alignment: "top" }), ...UNSEEN]}>
                <VStack key={rowKey} modifiers={[OWN_HEIGHT, measure(rowKey)]}>
                  <RowText texts={rowTexts(content)} />
                </VStack>
                <ZStack key={size} modifiers={[OWN_HEIGHT, measure(size)]}>
                  {roomFor.map((other) => (
                    <VStack key={notesText(other)} spacing={0}>
                      <RowText texts={rowTexts(other)} />
                      <Footer content={other} onPress={act} />
                    </VStack>
                  ))}
                </ZStack>
              </ZStack>
            )}
          </ZStack>
        ),
      })}
    >
      {content !== undefined && <ContentRow content={content} onPress={act} />}
      {children}
    </Section>
  );
}

const UNSEEN = [hidden(true), accessibilityHidden(true)];
const OWN_HEIGHT = fixedSize({ horizontal: false, vertical: true });

/**
 * What the one row holds. An action that comes with something said, as "Try again" does, goes under the
 * row, so that a second tap on it can't press the action that comes to the row in its place.
 */
function rowTexts({ lead, action }: SettingsGroupContent): readonly string[] {
  return lead === null ? labelsOf(action) : [lead.text];
}

/** The same for every label an action can show, because its row is then as tall for each. */
function rowWords({ lead, action }: SettingsGroupContent): string {
  return lead?.text ?? action?.labels.join(" ") ?? "";
}

/** The label on show comes first. */
function labelsOf(action: SettingsGroupContent["action"]): readonly string[] {
  return action === null ? [] : [...new Set([action.label, ...action.labels])];
}

function ContentRow({ content, onPress }: { content: SettingsGroupContent; onPress: () => void }) {
  const theme = useTheme();
  const { lead, action } = content;
  const isLoading = lead?.is === "loading";

  return action === null || lead !== null ? (
    <Group modifiers={[listRowBackground(theme.background.val)]}>
      <RowContent
        texts={rowTexts(content)}
        busy={isLoading}
        color={isLoading ? theme.muted.val : theme.color.val}
      />
    </Group>
  ) : (
    <Button
      onPress={onPress}
      modifiers={[...pressRow(theme.background.val), accessibilityLabel(action.label)]}
    >
      <RowContent texts={rowTexts(content)} busy={action.busy} />
    </Button>
  );
}

interface RowContentProps {
  texts: readonly string[];
  busy: boolean;
  color?: string;
}

function RowContent({ texts, busy, color }: RowContentProps) {
  return (
    <ZStack alignment="topLeading" modifiers={[contentShape(shapes.rectangle())]}>
      <RowText texts={texts} {...(color !== undefined && { color })} />
      {busy && (
        <HStack>
          {/* As tall as the first line, which the spinner stands beside. */}
          <Text modifiers={[...ROW_TEXT, ...UNSEEN]}> </Text>
          <Spacer />
          <ProgressView />
        </HStack>
      )}
    </ZStack>
  );
}

const ROW_WIDTH = frame({ maxWidth: Infinity, alignment: "leading" });

/** Shows the first of `texts` and is as tall as the tallest, so that it holds still as an action's words change. */
function RowText({ texts, color }: { texts: readonly string[]; color?: string }) {
  const [shown, ...others] = texts;

  return (
    <ZStack alignment="topLeading">
      <Text
        modifiers={[
          ...ROW_TEXT,
          ROW_WIDTH,
          ...(color === undefined ? [] : [foregroundStyle(color)]),
        ]}
      >
        {shown}
      </Text>
      {others.map((text) => (
        <Text key={text} modifiers={[...ROW_TEXT, ROW_WIDTH, ...UNSEEN]}>
          {text}
        </Text>
      ))}
    </ZStack>
  );
}

function Footer({ content, onPress }: { content: SettingsGroupContent; onPress: () => void }) {
  const theme = useTheme();
  const { lead, action, problem } = content;
  const notes = notesText(content);

  return (
    <VStack alignment="leading" spacing={PROBLEM_GAP} modifiers={[ROW_WIDTH]}>
      {lead !== null && action !== null && (
        <Button
          onPress={onPress}
          modifiers={[buttonStyle("borderless"), accessibilityLabel(action.label)]}
        >
          <VStack
            modifiers={[padding({ vertical: FINGER_ROOM }), contentShape(shapes.rectangle())]}
          >
            <RowText texts={labelsOf(action)} />
          </VStack>
        </Button>
      )}
      {problem !== null && (
        <Text modifiers={[NOTE_FONT, foregroundStyle(theme.error.val)]}>{problem}</Text>
      )}
      {notes !== "" && (
        <Text modifiers={[NOTE_FONT, foregroundStyle(theme.muted.val)]}>{notes}</Text>
      )}
    </VStack>
  );
}

/** A row's own background takes away the system's sign of a press. This style dims the words instead. */
function pressRow(background: string) {
  return [listRowBackground(background), buttonStyle("borderless")];
}

/** A row that opens a legal page, in a browser over the app. */
export function SettingsLegalLink({ id, label }: { id: LegalDocumentId; label: string }) {
  return (
    <LeavingRow
      label={label}
      onPress={() => {
        openLegalPage?.(legalPageAddress(id));
      }}
    />
  );
}

/** The published contact address, under what it is for. It opens a new message in the mail app. */
export function SettingsMailLink({ label, address }: { label: string; address: string }) {
  return (
    <LeavingRow
      label={label}
      detail={address}
      onPress={() => {
        void Linking.openURL(`mailto:${address}`);
      }}
    />
  );
}

interface LeavingRowProps {
  label: string;
  /** Said under the label, more quietly. */
  detail?: string;
  onPress: () => void;
}

/** A row that opens something outside the app. */
function LeavingRow({ label, detail, onPress }: LeavingRowProps) {
  const theme = useTheme();

  return (
    <Button
      onPress={onPress}
      modifiers={[
        ...pressRow(theme.background.val),
        accessibilityLabel(detail === undefined ? label : `${label} ${detail}`),
        accessibilityAddTraits(["isLink"]),
      ]}
    >
      <HStack modifiers={[contentShape(shapes.rectangle())]}>
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[...ROW_TEXT, foregroundStyle(theme.color.val)]}>{label}</Text>
          {detail !== undefined && (
            <Text modifiers={[NOTE_FONT, foregroundStyle(theme.muted.val)]}>{detail}</Text>
          )}
        </VStack>
        <Spacer />
        <Image
          systemName="arrow.up.right"
          color={theme.muted.val}
          modifiers={[NOTE_FONT, accessibilityHidden(true)]}
        />
      </HStack>
    </Button>
  );
}
