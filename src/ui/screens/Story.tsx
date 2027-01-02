import { useLocalSearchParams } from "expo-router";
import { useState, type ReactNode } from "react";
import { Button, Paragraph, YStack } from "tamagui";
import { z } from "zod";

import { describeFailure } from "../../client/logic/messages";
import { STORY_COLUMN, topRoomFor } from "../../client/logic/storyLayout";
import { useBlocksAnswered } from "../../client/hooks/useBlocks";
import { useStory } from "../../client/hooks/useStory";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { useToast } from "../../client/hooks/useToast";
import { otherAuthorsIn, type StoryLoad } from "../../client/services/story";
import { normaliseStoryId } from "../../shared/validation";
import { JoinStory } from "../domain-components/JoinStory";
import { NotFound } from "./NotFound";
import { LeftStory } from "../domain-components/LeftStory";
import { OpeningStory } from "../domain-components/OpeningStory";
import { SignedOutStory } from "../domain-components/SignedOutStory";
import { StoryBoard } from "../domain-components/StoryBoard";
import { StoryFrame } from "../domain-components/StoryFrame";
import { StoryRail } from "../domain-components/StoryRail";
import { primaryButton } from "../shell/buttonStyles";
import { usePageBarRoom } from "../shell/PageBar";
import { Toast } from "../shell/Toast";
import { noteStyle } from "../shell/textStyles";

type FailedLoad = Extract<StoryLoad, { type: "failed" }>;

const paramsSchema = z.object({ storyId: z.string() });

/** `/<id>`: a way to join for non-participants, otherwise the story board. IDs are case-insensitive. */
export function Story() {
  const params = paramsSchema.safeParse(useLocalSearchParams());
  const storyId = params.success ? normaliseStoryId(params.data.storyId) : null;
  const toast = useToast();

  if (storyId === null) {
    return <NotFound />;
  }

  return (
    <>
      <LoadedStory
        key={storyId}
        storyId={storyId}
        onAnsweredLate={(notice) => {
          toast.show({ text: notice });
        }}
        onNameKept={(notice) => {
          toast.show({ text: notice, stays: true });
        }}
      />
      <YStack position="absolute" b={0} l={0} r={0} z={30} pointerEvents="box-none">
        <Toast message={toast.message} onUndo={toast.close} onClose={toast.close} />
      </YStack>
    </>
  );
}

interface LoadedStoryProps {
  storyId: string;
  onAnsweredLate: (notice: string) => void;
  /** Some of the joiner's other stories could not take their new name. */
  onNameKept: (notice: string) => void;
}

function LoadedStory({ storyId, onAnsweredLate, onNameKept }: LoadedStoryProps) {
  const { load, refetch, tryAgain } = useStory(storyId);
  const [wasOpen, setWasOpen] = useState(false);
  // Each page asks for itself: an answer stays, and a story has more authors than its opening.
  const storyBlocksKnown = useBlocksAnswered(load.type === "loaded" ? otherAuthorsIn(load) : null);
  const leftBlocksKnown = useBlocksAnswered(load.type === "left" ? otherAuthorsIn(load) : null);
  const showsOpening = load.type === "not_joined" && load.story !== null;
  const openingBlockKnown = useBlocksAnswered(showsOpening ? otherAuthorsIn(load) : null);

  if (load.type === "loaded" && !wasOpen) {
    setWasOpen(true);
  }

  if (load.type === "not_found") {
    return <NotFound missing="story" />;
  }
  if (load.type === "not_joined" && (load.story === null || openingBlockKnown)) {
    return (
      <JoinStory
        storyId={storyId}
        story={load.story}
        onJoined={(notice) => {
          if (notice !== null) {
            onNameKept(notice);
          }
          refetch();
        }}
      />
    );
  }
  if (load.type === "signed_out") {
    return <SignedOutStory storyId={storyId} participantId={load.participantId} />;
  }
  if (load.type === "left" && leftBlocksKnown) {
    return (
      <LeftStory
        storyId={storyId}
        displayName={load.displayName}
        opening={load.opening}
        openingAuthorId={load.openingAuthorId}
        openingIsMine={load.openingIsMine}
        openingRemoved={load.openingRemoved}
        suspended={load.suspended}
        participantId={load.participantId}
        needsCopyrightTerms={load.needsCopyrightTerms}
        replacesStory={wasOpen}
        refreshFailed={load.refreshFailed}
        retrying={load.retrying === true}
        onTryAgain={tryAgain}
        onRejoined={refetch}
      />
    );
  }
  if (load.type === "failed") {
    return (
      <EmptyStoryPage>
        <YStack gap={12} items="flex-start">
          {/* The button stays while it tries, so a keyboard keeps its place on the page. */}
          {load.retrying === true ? (
            <Paragraph key="trying" role="status" {...noteStyle} color="muted">
              Opening the story…
            </Paragraph>
          ) : (
            <Paragraph key="failure" role="alert" {...noteStyle} fontWeight="600">
              {describeLoadFailure(load)}
            </Paragraph>
          )}
          <Button {...primaryButton} aria-busy={load.retrying === true} onPress={tryAgain}>
            {load.retrying === true ? "Trying…" : "Try again"}
          </Button>
        </YStack>
      </EmptyStoryPage>
    );
  }
  if (load.type !== "loaded" || !storyBlocksKnown) {
    return (
      <EmptyStoryPage>
        <OpeningStory />
      </EmptyStoryPage>
    );
  }

  return (
    <StoryBoard
      key={load.view.me}
      storyId={storyId}
      view={load.view}
      refreshFailed={load.refreshFailed}
      refetch={refetch}
      onAnsweredLate={onAnsweredLate}
    />
  );
}

function EmptyStoryPage({ children }: { children: ReactNode }) {
  const layout = useStoryLayout();
  const wide = layout.kind !== "phone";
  const topRoom = topRoomFor(layout, usePageBarRoom(wide));

  return (
    <YStack flex={1} position="relative">
      <StoryFrame
        layout={layout}
        topRoom={topRoom}
        bar={null}
        rail={<StoryRail view={null} offset={layout.sideRoom} />}
      >
        <YStack {...(wide && { maxW: STORY_COLUMN })}>{children}</YStack>
      </StoryFrame>
    </YStack>
  );
}

// The generic message names nothing, so only a network failure, which already says what to do, keeps its own.
function describeLoadFailure({ failure, unanswered }: FailedLoad): string {
  if (unanswered === true) {
    return "The server hasn’t answered yet. Wait a moment, or try again.";
  }

  return failure.type === "network"
    ? describeFailure(failure)
    : "Couldn’t load the story. Try again.";
}
