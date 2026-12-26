import { useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Anchor,
  Button,
  H2,
  H3,
  Paragraph,
  XStack,
  YStack,
  type TamaguiTextElement,
} from "tamagui";

import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { notesText, type SettingsGroupContent } from "../../client/logic/settingsGroup";
import { updateThen } from "../../client/platform/platformCommit";
import { announce } from "../../client/platform/platformAnnounce";
import { focusIfLost, focusInPlace, showInList } from "../../client/platform/platformFocus";
import { legalDocumentOpened } from "../../client/services/legalDocumentOpened";
import type { LegalDocumentId } from "../../shared/legalDocuments";
import { AnnouncementRegion } from "./AnnouncementRegion";
import { buttonTextStyle, secondaryButton } from "./buttonStyles";
import { LegalLink } from "./LegalLink";
import { noteSettingsLeft } from "./SettingsLink";
import { SimplePage } from "./SimplePage";
import { bodyTextStyle, linkStyle, noteStyle, pageTitleStyle } from "./textStyles";

const TITLE = "Settings";
const NAMES_WIDTH = 208;
const TEXT_WIDTH = 504;
/** The room above the words of a link that stands by itself, and how much of it a phone has a use for. */
const LINK_ROOM = 12;
const LINK_ROOM_USED = 6;

/** The settings, in groups. `SettingsPage.native.tsx` draws the platform's own list in the store apps. */
export function SettingsPage({ children }: { children: ReactNode }) {
  const { kind } = useStoryLayout();

  return (
    <SimplePage title={TITLE} fillsColumn>
      <YStack>
        <H2
          ref={comeAndGo}
          tabIndex={-1}
          outlineStyle="none"
          {...pageTitleStyle}
          pt={kind === "desk" ? 6 : 0}
          pb={kind === "desk" ? 32 : 20}
        >
          {TITLE}
        </H2>
        {children}
      </YStack>
      <AnnouncementRegion />
    </SimplePage>
  );
}

// Outside the component, so that it runs as the page comes and goes and not on each render.
function comeAndGo(title: unknown): void {
  if (title === null) {
    noteSettingsLeft();
  } else {
    focusInPlace(title);
  }
}

export interface SettingsGroupProps {
  title: string;
  content?: SettingsGroupContent;
  /** What may take the place of `content`. The group is as tall as the tallest of them. */
  roomFor?: readonly SettingsGroupContent[];
  /** Resolves, once it is over, to what a screen reader should hear of it. */
  onAction?: () => Promise<string | null>;
  children?: ReactNode;
}

const NOTHING_ELSE: readonly SettingsGroupContent[] = [];

export function SettingsGroup({
  title,
  content,
  roomFor = NOTHING_ELSE,
  onAction,
  children,
}: SettingsGroupProps) {
  const phone = useStoryLayout().kind === "phone";
  const firstLine = useRef<TamaguiTextElement>(null);

  const act = (): void => {
    const failure = content?.lead?.is === "failure" ? content.lead.text : null;
    void (async () => {
      const outcome = (await onAction?.()) ?? null;
      // The alert that says so has not changed, so it is not read out again by itself.
      if (outcome !== null && outcome === failure) {
        announce(outcome);
      }
      // The button may have gone, and focus with it. Focus then goes to what is said in its place.
      updateThen(
        () => undefined,
        () => {
          focusIfLost(() => firstLine.current);
        },
      );
    })();
  };

  return (
    <YStack
      role="group"
      aria-label={title}
      borderTopWidth={1}
      borderColor="soft"
      pt={phone ? 24 : 28}
      pb={phone ? 28 : 32}
      gap={phone ? 10 : 32}
      {...(!phone && { flexDirection: "row" })}
    >
      <H3
        fontFamily="body"
        fontSize={19}
        lineHeight="26px"
        fontWeight="600"
        {...(!phone && { w: NAMES_WIDTH, shrink: 0 })}
      >
        {title}
      </H3>
      <YStack {...(phone ? { w: "100%" } : { flex: 1, pt: 1 })}>
        {content !== undefined && (
          <XStack items="flex-start">
            <Content content={content} firstLine={firstLine} onAct={act} />
            {roomFor.map((other) => (
              <Content key={notesText(other)} content={other} />
            ))}
          </XStack>
        )}
        {/* A link's room for a finger would push its words out of line with what is above or beside them. */}
        {children !== undefined && (
          <YStack mt={phone ? -LINK_ROOM_USED : -LINK_ROOM}>{children}</YStack>
        )}
      </YStack>
    </YStack>
  );
}

interface ContentProps {
  content: SettingsGroupContent;
  firstLine?: RefObject<TamaguiTextElement | null>;
  /** Without it the content only takes up its room. */
  onAct?: () => void;
}

/** Laid over its neighbours, so that the row is as tall as the tallest of them. */
function Content({ content, firstLine, onAct }: ContentProps) {
  const { lead, notes, action, problem } = content;
  const [firstNote, ...otherNotes] = notes;
  const first = [lead?.text, firstNote].filter((said) => said !== undefined).join(" ");

  return (
    <YStack
      w="100%"
      shrink={0}
      mr="-100%"
      gap={8}
      items="flex-start"
      {...(onAct === undefined && {
        "aria-hidden": true,
        visibility: "hidden",
        pointerEvents: "none",
      })}
    >
      <Paragraph
        key={lead?.is ?? "about the action"}
        {...(firstLine !== undefined && { ref: firstLine })}
        {...bodyTextStyle}
        maxW={TEXT_WIDTH}
        {...(onAct !== undefined && { tabIndex: -1 })}
        outlineStyle="none"
        color={lead?.is === "loading" ? "muted" : "color"}
        {...(onAct !== undefined && lead !== null && { role: SAID_AS[lead.is] })}
      >
        {first}
      </Paragraph>
      {otherNotes.map((note) => (
        <Paragraph key={note} {...bodyTextStyle} maxW={TEXT_WIDTH}>
          {note}
        </Paragraph>
      ))}
      {action !== null &&
        (onAct === undefined ? (
          <YStack {...ACTION_BOX} borderWidth={1}>
            <ActionLabel action={action} />
          </YStack>
        ) : (
          <Button
            // Focus must not pass to another action that takes this one's place.
            key={action.press}
            {...secondaryButton}
            mt={12}
            aria-busy={action.busy}
            onPress={onAct}
          >
            <ActionLabel action={action} />
          </Button>
        ))}
      {problem !== null && (
        <Paragraph
          {...noteStyle}
          mb={-14}
          color="error"
          {...(onAct !== undefined && { role: "alert" })}
        >
          {problem}
        </Paragraph>
      )}
    </YStack>
  );
}

const SAID_AS = { answer: "status", loading: "status", failure: "alert" } as const;
const ACTION_BOX = { mt: 12, minH: 48, py: 8, px: 20, justify: "center" } as const;

/** As large as the largest label it can take, so that the button holds still as its words change. */
function ActionLabel({ action }: { action: NonNullable<SettingsGroupContent["action"]> }) {
  return (
    <YStack display="grid" items="center">
      <Paragraph {...buttonTextStyle} gridArea="1 / 1" text="center">
        {action.label}
      </Paragraph>
      {action.labels.map((label) => (
        <Paragraph
          key={label}
          {...buttonTextStyle}
          gridArea="1 / 1"
          text="center"
          aria-hidden
          visibility="hidden"
        >
          {label}
        </Paragraph>
      ))}
    </YStack>
  );
}

/** A row that opens a legal page, in the same tab: nothing on this page can be lost by leaving it. */
export function SettingsLegalLink({ id, label }: { id: LegalDocumentId; label: string }) {
  // One function for good, so that it runs as the link comes and not on each render. The title has
  // taken focus by then, because it comes before.
  const [focusOnReturn] = useState(() => (link: unknown) => {
    if (link !== null && legalDocumentOpened.take(id)) {
      focusInPlace(link);
      showInList(link);
    }
  });

  return (
    <XStack>
      <LegalLink
        id={id}
        label={label}
        sameTab
        linkRef={focusOnReturn}
        onOpen={() => {
          legalDocumentOpened.keep(id);
        }}
      />
    </XStack>
  );
}

/** The published contact address, under what it is for. It opens a new message in the mail app. */
export function SettingsMailLink({ label, address }: { label: string; address: string }) {
  const phone = useStoryLayout().kind === "phone";

  return (
    <YStack items="flex-start" pt={phone ? LINK_ROOM_USED : LINK_ROOM}>
      <Paragraph {...bodyTextStyle}>{label}</Paragraph>
      <Anchor href={`mailto:${address}`} {...linkStyle} py="3">
        {address}
      </Anchor>
    </YStack>
  );
}
