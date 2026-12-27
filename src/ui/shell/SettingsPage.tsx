import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Anchor,
  Button,
  H2,
  H3,
  Label,
  Paragraph,
  RadioGroup,
  XStack,
  YStack,
  type TamaguiElement,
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
import { usePageBarRoom } from "./PageBar";
import { RouteLink } from "./RouteLink";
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
  /** For the web, to bring the group into view and to give focus back to its action. */
  groupRef?: (group: TamaguiElement | null) => void;
  actionRef?: RefObject<TamaguiElement | null>;
  /**
   * Puts the group's own link above its words, for a group whose action may give way to that link: a
   * second press of the action then lands on words.
   */
  linkFirst?: boolean;
  children?: ReactNode;
}

const NOTHING_ELSE: readonly SettingsGroupContent[] = [];

export function SettingsGroup({
  title,
  content,
  roomFor = NOTHING_ELSE,
  onAction,
  groupRef,
  actionRef,
  linkFirst = false,
  children,
}: SettingsGroupProps) {
  const phone = useStoryLayout().kind === "phone";
  const barRoom = usePageBarRoom(!phone);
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

  // A link's room for a finger would push its words out of line with what is beside them.
  const isLinkOnTop = linkFirst || content === undefined;
  const links = Boolean(children) && (
    <YStack {...(isLinkOnTop && { mt: phone ? -LINK_ROOM_USED : -LINK_ROOM })}>{children}</YStack>
  );

  return (
    <YStack
      {...(groupRef !== undefined && { ref: groupRef })}
      // The page bar lies over the top of the window.
      style={{ scrollMarginTop: barRoom }}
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
        {/* Laid over one another, so that the row is as tall as the tallest of them. */}
        <XStack items="flex-start">
          <YStack {...ONE_OF_MANY}>
            {isLinkOnTop && links}
            {content !== undefined && (
              <Content
                content={content}
                firstLine={firstLine}
                {...(actionRef !== undefined && { actionRef })}
                onAct={act}
              />
            )}
            {!isLinkOnTop && links}
          </YStack>
          {roomFor.map((other) => (
            <YStack
              key={notesText(other)}
              {...ONE_OF_MANY}
              aria-hidden
              visibility="hidden"
              pointerEvents="none"
            >
              <Content content={other} />
            </YStack>
          ))}
        </XStack>
      </YStack>
    </YStack>
  );
}

interface ContentProps {
  content: SettingsGroupContent;
  firstLine?: RefObject<TamaguiTextElement | null>;
  actionRef?: RefObject<TamaguiElement | null>;
  /** Without it the content only takes up its room. */
  onAct?: () => void;
}

const ONE_OF_MANY = { w: "100%", shrink: 0, mr: "-100%" } as const;

function Content({ content, firstLine, actionRef, onAct }: ContentProps) {
  const { lead, notes, action, problem } = content;
  const [firstNote, ...otherNotes] = notes;
  const first = [lead?.text, firstNote].filter((said) => said !== undefined).join(" ");
  const actionGap = first === "" ? 0 : 12;

  return (
    <YStack gap={8} items="flex-start">
      {first !== "" && (
        <Paragraph
          key={lead?.is ?? "about the action"}
          {...(firstLine !== undefined && { ref: firstLine })}
          {...bodyTextStyle}
          maxW={TEXT_WIDTH}
          {...(onAct !== undefined && { tabIndex: -1 })}
          outlineStyle="none"
          color={lead?.is === "loading" ? "muted" : "color"}
          {...(onAct !== undefined &&
            lead !== null &&
            lead.is !== "fact" && { role: SAID_AS[lead.is] })}
        >
          {first}
        </Paragraph>
      )}
      {otherNotes.map((note) => (
        <Paragraph key={note} {...bodyTextStyle} maxW={TEXT_WIDTH}>
          {note}
        </Paragraph>
      ))}
      {action !== null &&
        (onAct === undefined ? (
          <YStack {...ACTION_BOX} mt={actionGap} borderWidth={1}>
            <ActionLabel action={action} />
          </YStack>
        ) : (
          <Button
            // Focus must not pass to another action that takes this one's place.
            key={action.press}
            {...(actionRef !== undefined && { ref: actionRef })}
            {...secondaryButton}
            mt={actionGap}
            aria-busy={action.busy}
            disabled={action.disabled === true}
            onPress={onAct}
          >
            <ActionLabel action={action} {...(action.destructive === true && { color: "error" })} />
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
const ACTION_BOX = { minH: 48, py: 8, px: 20, justify: "center" } as const;

interface ActionLabelProps {
  action: NonNullable<SettingsGroupContent["action"]>;
  color?: "color" | "error";
}

/** As large as the largest label it can take, so that the button holds still as its words change. */
function ActionLabel({ action, color = "color" }: ActionLabelProps) {
  return (
    <YStack display="grid" items="center">
      <Paragraph {...buttonTextStyle} color={color} gridArea="1 / 1" text="center">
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

export interface SettingsChoiceProps {
  /** Tells a screen reader what is chosen. The group's title says it to everyone else. */
  label: string;
  choices: readonly { value: string; label: string }[];
  chosen: string;
  onChoose: (value: string) => void;
}

// Tamagui moves focus into the group in a way that hides the browser's `focus-visible` ring.
const ringOnAnyFocus = {
  outlineColor: "focus:primary",
  outlineStyle: "focus:solid",
  outlineWidth: "focus:2px",
  outlineOffset: 2,
} as const;

/** One choice from a few that all show, which takes effect at once. */
export function SettingsChoice({ label, choices, chosen, onChoose }: SettingsChoiceProps) {
  const id = useId();

  return (
    <RadioGroup aria-label={label} value={chosen} onValueChange={onChoose}>
      {choices.map((choice) => (
        <XStack key={choice.value} items="center" gap={12}>
          <RadioGroup.Item
            id={`${id}${choice.value}`}
            value={choice.value}
            size="xl"
            {...ringOnAnyFocus}
          >
            <RadioGroup.Indicator />
          </RadioGroup.Item>
          <Label htmlFor={`${id}${choice.value}`} {...bodyTextStyle} flex={1} minH={44}>
            {choice.label}
          </Label>
        </XStack>
      ))}
    </RadioGroup>
  );
}

/** A link to another page of the app. */
export function SettingsRouteLink({ href, label }: { href: string; label: string }) {
  return (
    <XStack>
      <RouteLink href={href} {...linkStyle} py="3">
        {label}
      </RouteLink>
    </XStack>
  );
}

/** A link to a page of another website, in a tab of its own. */
export function SettingsWebLink({ href, label }: { href: string; label: string }) {
  return (
    <XStack>
      <Anchor href={href} target="_blank" rel="noopener noreferrer" {...linkStyle} py="3">
        {label}
      </Anchor>
    </XStack>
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
