import { Paragraph, XStack, YStack } from "tamagui";

import { describeTimeLeft } from "../../client/logic/format";
import { canSkipTurn, headline, turnHolder } from "../../client/logic/storyRules";
import { departedWriters, isolated, turnWriters } from "../../client/logic/turnSummary";
import { shareLinkLabel } from "../../client/platform/platformShareLink";
import { useTurnAlerts } from "../../client/services/turnAlerts";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import type { StoryView } from "../../shared/api";
import { Chevron } from "../shell/Chevron";
import { CONTACT_EMAIL } from "../../client/logic/support";
import { InstallButton } from "../shell/InstallButton";
import { InfoRow, PressRow, RowGroup } from "../shell/RowGroup";
import { writeToSupport } from "../shell/contact";
import { TurnAlertsSwitch } from "./TurnAlertsSwitch";
import { WriterInitials } from "./WriterInitials";

export interface StoryActions {
  /** What the server is being asked to do. */
  working: "skip" | "leave" | null;
  onSkip: () => void;
  onWhoWroteWhat: () => void;
  onGoToStart: () => void;
  onInvite: () => void;
  onLeave: () => void;
}

interface StoryDetailsProps extends StoryActions {
  view: StoryView;
  now: number;
  blocks: BlocksValue;
}

export function StoryDetails({ view, now, blocks, ...actions }: StoryDetailsProps) {
  const alerts = useTurnAlerts();
  const holder = turnHolder(view);
  const departed = departedWriters(view);
  const { endsAt } = view.turn;

  return (
    <YStack pb={8}>
      <Paragraph color="muted" fontSize={16} lineHeight="24px">
        {headline(view, holder === null ? null : isolated(holder.displayName))}
        {endsAt !== null && ` · ${describeTimeLeft(endsAt, now)}`}
      </Paragraph>
      <GroupTitle>Turn order</GroupTitle>
      <RowGroup label="Turn order">
        {turnWriters(view).map(({ id, userId, displayName, initials, hasTurn, isMe, isNext }) => (
          <WriterRow
            key={id}
            name={`${isolated(displayName)}${isMe ? " (you)" : ""}`}
            initials={initials}
            hasTurn={hasTurn}
            blocked={blocks.blockIdFor(userId) !== null}
            place={hasTurn ? "Has the turn" : isNext ? "Next" : ""}
          />
        ))}
      </RowGroup>
      {canSkipTurn(view) && holder !== null && (
        <YStack mt={8}>
          <RowGroup>
            <PressRow
              label={
                actions.working === "skip"
                  ? "Skipping…"
                  : `Skip ${isolated(holder.displayName)}’s turn`
              }
              disabled={actions.working !== null}
              onPress={actions.onSkip}
            />
          </RowGroup>
        </YStack>
      )}
      {departed.length > 0 && (
        <>
          <GroupTitle>Left the story</GroupTitle>
          <RowGroup label="Left the story">
            {departed.map(({ userId, displayName, initials }) => (
              <WriterRow
                key={userId}
                name={isolated(displayName)}
                initials={initials}
                hasTurn={false}
                blocked={blocks.blockIdFor(userId) !== null}
                place=""
              />
            ))}
          </RowGroup>
        </>
      )}
      <YStack mt={14}>
        <RowGroup>
          <PressRow
            label="Who wrote what"
            end={<Chevron to="right" />}
            onPress={actions.onWhoWroteWhat}
          />
          {view.passages.length > 1 && (
            <PressRow label="Go to the start" onPress={actions.onGoToStart} />
          )}
        </RowGroup>
      </YStack>
      <YStack mt={14}>
        <RowGroup>
          <PressRow
            label={shareLinkLabel}
            detail="Anyone with the link can join"
            onPress={actions.onInvite}
          />
          {alerts.state.type !== "unavailable" && (
            <InfoRow>
              <TurnAlertsSwitch />
            </InfoRow>
          )}
        </RowGroup>
      </YStack>
      <YStack mt={14}>
        <RowGroup>
          <PressRow
            label="Questions or feedback?"
            detail={CONTACT_EMAIL}
            onPress={writeToSupport}
          />
          <PressRow
            label={actions.working === "leave" ? "Leaving…" : "Leave story"}
            destructive
            disabled={actions.working !== null}
            onPress={actions.onLeave}
          />
        </RowGroup>
      </YStack>
      <YStack mt={14} items="flex-start">
        <InstallButton />
      </YStack>
    </YStack>
  );
}

function GroupTitle({ children }: { children: string }) {
  return (
    <Paragraph color="muted" fontSize={14} lineHeight="20px" mt={18} mb={6}>
      {children}
    </Paragraph>
  );
}

interface WriterRowProps {
  name: string;
  initials: string;
  hasTurn: boolean;
  blocked: boolean;
  place: string;
}

function WriterRow({ name, initials, hasTurn, blocked, place }: WriterRowProps) {
  const { largeText } = useStoryLayout();

  return (
    <InfoRow>
      <XStack flex={1} columnGap={12} items="center" flexWrap={largeText ? "wrap" : "nowrap"}>
        <XStack flex={1} minW={largeText ? "56%" : 0} gap={12} items="center">
          <WriterInitials initials={initials} hasTurn={hasTurn} />
          <YStack flex={1}>
            <Paragraph fontSize={16} lineHeight="22px">
              {name}
            </Paragraph>
            {blocked && (
              <Paragraph fontSize={14} lineHeight="19px" color="muted">
                Blocked by you
              </Paragraph>
            )}
          </YStack>
        </XStack>
        {place !== "" && (
          <Paragraph color="muted" fontSize={16} lineHeight="22px">
            {place}
          </Paragraph>
        )}
      </XStack>
    </InfoRow>
  );
}
