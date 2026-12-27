import {
  Button,
  Group,
  HStack,
  Host,
  Image,
  List,
  Picker,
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
  disabled,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  hidden,
  labelsHidden,
  listRowBackground,
  listSectionMargins,
  listStyle,
  multilineTextAlignment,
  onGeometryChange,
  padding,
  pickerStyle,
  scrollContentBackground,
  shapes,
  tag,
} from "@expo/ui/swift-ui/modifiers";
import { useRouter } from "expo-router";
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
import type { SettingsChoiceProps, SettingsGroupProps } from "./SettingsPage";

const NOTHING_ELSE: NonNullable<SettingsGroupProps["roomFor"]> = [];
const EDGE = 16;
const PROBLEM_GAP = 6;
/** Makes a line of text 44 points tall to press. */
const FINGER_ROOM = 11;
/** What the system leaves above and below the words of a row, and the least height it gives one. */
const ROW_PADDING = 13.5;
const ROW_HEIGHT = 52;
const ONE_LINE = [" "];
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
  linkFirst = false,
  children,
}: SettingsGroupProps) {
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const still = useStore(reduceMotion);
  const side = Math.max(EDGE, (width - STORY_COLUMN) / 2);
  const muted = foregroundStyle(theme.muted.val);
  const hasLink = Boolean(children);
  // A row under the link would read as one more thing to press, so what is said there goes below them.
  const shown = content !== undefined && linkFirst && hasLink ? withLeadBelow(content) : content;

  // SwiftUI animates what changes along with a number, so each change of the content gets the next one.
  const said = JSON.stringify(content);
  const [change, setChange] = useState({ said, count: 0 });
  if (change.said !== said) {
    setChange({ said, count: change.count + 1 });
  }

  // What is under the rows makes up for rows that are shorter than the tallest state's, so that nothing
  // below the group moves as one state takes the place of another.
  const [heights, setHeights] = useState<{ [key: string]: number }>({});
  const size = [width, fontScale].join(" ");
  const rowKey = `${size} ${hasLink ? "link" : ""} ${shown === undefined ? "" : rowWords(shown)}`;
  const tallest = heights[size];
  const row = heights[rowKey];
  const holdsRoom = shown !== undefined && roomFor.length > 0;
  const measured = tallest !== undefined && row !== undefined ? tallest - row : null;
  // Rows not measured yet keep the last ones' room, because letting go of it would move what is below.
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
      {...(shown !== undefined && {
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
            <Footer content={shown} onPress={act} />
            {/* Gone once measured, because it would tell of its place on every frame of a scroll. */}
            {holdsRoom && measured === null && (
              <ZStack modifiers={[frame({ height: 0, alignment: "top" }), ...UNSEEN]}>
                <VStack key={rowKey} spacing={0} modifiers={[OWN_HEIGHT, measure(rowKey)]}>
                  <RowsRoom rows={[...(hasLink ? [ONE_LINE] : []), ...rowTexts(shown)]} />
                </VStack>
                <ZStack key={size} modifiers={[OWN_HEIGHT, measure(size)]}>
                  {roomFor.map((other) => (
                    <VStack key={notesText(other)} spacing={0}>
                      <RowsRoom rows={rowTexts(other)} />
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
      {linkFirst && children}
      {shown !== undefined && <ContentRows content={shown} onPress={act} />}
      {!linkFirst && children}
    </Section>
  );
}

const UNSEEN = [hidden(true), accessibilityHidden(true)];
const OWN_HEIGHT = fixedSize({ horizontal: false, vertical: true });

function withLeadBelow(content: SettingsGroupContent): SettingsGroupContent {
  const { lead, notes } = content;

  return lead === null ? content : { ...content, lead: null, notes: [lead.text, ...notes] };
}

/**
 * What each row holds. An action that comes with something said, as "Try again" does, goes under the
 * row, so that a second tap on it can't press the action that comes to the row in its place. A fact
 * stays, and its action has a row under it.
 */
function rowTexts(content: SettingsGroupContent): readonly (readonly string[])[] {
  const { lead, action } = content;

  return [
    ...(lead === null ? [] : [[lead.text]]),
    ...(action !== null && hasActionRow(content) ? [labelsOf(action)] : []),
  ];
}

function hasActionRow({ lead }: SettingsGroupContent): boolean {
  return lead === null || lead.is === "fact";
}

/** The same for every label an action can show, because its row is then as tall for each. */
function rowWords(content: SettingsGroupContent): string {
  const { lead, action } = content;

  return [lead?.text, ...(hasActionRow(content) ? (action?.labels ?? []) : [])].join(" ");
}

/** The label on show comes first. */
function labelsOf(action: NonNullable<SettingsGroupContent["action"]>): readonly string[] {
  return [...new Set([action.label, ...action.labels])];
}

/** As tall as `rows` are in the list, which has its own room above and below each. */
function RowsRoom({ rows }: { rows: readonly (readonly string[])[] }) {
  return rows.map((texts) => (
    <VStack
      key={texts.join(" ")}
      modifiers={[padding({ vertical: ROW_PADDING }), frame({ minHeight: ROW_HEIGHT })]}
    >
      <RowText texts={texts} />
    </VStack>
  ));
}

function ContentRows({ content, onPress }: { content: SettingsGroupContent; onPress: () => void }) {
  const theme = useTheme();
  const { lead, action } = content;
  const isLoading = lead?.is === "loading";

  return (
    <>
      {lead !== null && (
        <Group modifiers={[listRowBackground(theme.background.val)]}>
          <RowContent
            texts={[lead.text]}
            busy={isLoading}
            color={isLoading ? theme.muted.val : theme.color.val}
          />
        </Group>
      )}
      {action !== null && hasActionRow(content) && (
        <Button
          onPress={onPress}
          modifiers={[
            ...pressRow(theme.background.val),
            accessibilityLabel(action.label),
            disabled(action.disabled === true),
          ]}
        >
          <RowContent
            texts={labelsOf(action)}
            busy={action.busy}
            {...(action.destructive === true && { color: theme.error.val })}
          />
        </Button>
      )}
    </>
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
  const { action, problem } = content;
  const notes = notesText(content);

  return (
    <VStack alignment="leading" spacing={PROBLEM_GAP} modifiers={[ROW_WIDTH]}>
      {action !== null && !hasActionRow(content) && (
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

/** A row for each choice, with the system's tick on the chosen one. */
export function SettingsChoice({ label, choices, chosen, onChoose }: SettingsChoiceProps) {
  const theme = useTheme();

  return (
    <Picker
      label={label}
      selection={chosen}
      onSelectionChange={onChoose}
      modifiers={[pickerStyle("inline"), labelsHidden(), listRowBackground(theme.background.val)]}
    >
      {choices.map((choice) => (
        <Text
          key={choice.value}
          modifiers={[...ROW_TEXT, foregroundStyle(theme.color.val), tag(choice.value)]}
        >
          {choice.label}
        </Text>
      ))}
    </Picker>
  );
}

/** A row that opens another page of the app. */
export function SettingsRouteLink({ href, label }: { href: string; label: string }) {
  const theme = useTheme();
  const router = useRouter();

  return (
    <Button
      onPress={() => {
        router.push(href);
      }}
      modifiers={[
        ...pressRow(theme.background.val),
        accessibilityLabel(label),
        accessibilityAddTraits(["isLink"]),
      ]}
    >
      <HStack modifiers={[contentShape(shapes.rectangle())]}>
        <Text modifiers={ROW_TEXT}>{label}</Text>
        <Spacer />
      </HStack>
    </Button>
  );
}

/** A row that opens a page of another website, in the browser. */
export function SettingsWebLink({ href, label }: { href: string; label: string }) {
  return (
    <LeavingRow
      label={label}
      onPress={() => {
        void Linking.openURL(href);
      }}
    />
  );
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
