import { useLocalSearchParams } from "expo-router";
import { useState, type ReactNode } from "react";
import { Button, Paragraph, YStack } from "tamagui";
import { z } from "zod";

import type { ApiFailure } from "../../client/api/api";
import { describeFailure } from "../../client/logic/messages";
import { STORY_COLUMN } from "../../client/logic/storyLayout";
import { useBlocksAnswered } from "../../client/hooks/useBlocks";
import { useStory } from "../../client/hooks/useStory";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { useToast } from "../../client/hooks/useToast";
import { otherAuthorsIn } from "../../client/services/story";
import { normaliseStoryId } from "../../shared/validation";
import { JoinForm } from "../domain-components/JoinForm";
import { NotFound } from "./NotFound";
import { LeftStory } from "../domain-components/LeftStory";
import { OpeningStory } from "../domain-components/OpeningStory";
import { Rejoin } from "../domain-components/Rejoin";
import { SignedOutStory } from "../domain-components/SignedOutStory";
import { StoryBoard } from "../domain-components/StoryBoard";
import { StoryFrame, topRoomFor } from "../domain-components/StoryFrame";
import { StoryRail } from "../domain-components/StoryRail";
import { primaryButton } from "../shell/buttonStyles";
import { usePageBarRoom } from "../shell/PageBar";
import { PlainHeader } from "../shell/PlainHeader";
import { SimplePage } from "../shell/SimplePage";
import { Toast } from "../shell/Toast";
import { noteStyle } from "../shell/textStyles";

const paramsSchema = z.object({ storyId: z.string() });

/** `/<id>`: a join form for non-participants, otherwise the story board. IDs are case-insensitive. */
export function Story() {
  const params = paramsSchema.safeParse(useLocalSearchParams());
  const storyId = params.success ? normaliseStoryId(params.data.storyId) : null;
  const toast = useToast();

  if (storyId === null) {
    return (
      <>
        <PlainHeader />
        <NotFound />
      </>
    );
  }

  return (
    <>
      <LoadedStory
        key={storyId}
        storyId={storyId}
        onAnsweredLate={(notice) => {
          toast.show({ text: notice });
        }}
      />
      <Toast message={toast.message} onUndo={toast.close} onClose={toast.close} />
    </>
  );
}

interface LoadedStoryProps {
  storyId: string;
  onAnsweredLate: (notice: string) => void;
}

function LoadedStory({ storyId, onAnsweredLate }: LoadedStoryProps) {
  const { load, refetch } = useStory(storyId);
  const [wasOpen, setWasOpen] = useState(false);
  const showsText = load.type === "loaded" || load.type === "left";
  const blocksKnown = useBlocksAnswered(showsText ? otherAuthorsIn(load) : null);

  if (load.type === "loaded" && !wasOpen) {
    setWasOpen(true);
  }

  if (load.type === "not_found") {
    return (
      <>
        <PlainHeader />
        <NotFound message="That story doesn’t exist. Check the link and try again." />
      </>
    );
  }
  if (load.type === "not_joined") {
    return (
      <SimplePage>
        <PlainHeader />
        <JoinForm storyId={storyId} onJoined={refetch} />
      </SimplePage>
    );
  }
  if (load.type === "signed_out") {
    return (
      <SimplePage>
        <PlainHeader />
        <SignedOutStory storyId={storyId} participantId={load.participantId} />
      </SimplePage>
    );
  }
  if (load.type === "left" && wasOpen) {
    return (
      <EmptyStoryPage>
        <LeftStory storyId={storyId} displayName={load.displayName} onRejoined={refetch} />
      </EmptyStoryPage>
    );
  }
  if (load.type === "left" && blocksKnown) {
    return (
      <SimplePage>
        <PlainHeader />
        <Rejoin
          storyId={storyId}
          displayName={load.displayName}
          opening={load.opening}
          openingAuthorId={load.openingAuthorId}
          openingIsMine={load.openingIsMine}
          onRejoined={refetch}
        />
      </SimplePage>
    );
  }
  if (load.type === "failed") {
    return (
      <EmptyStoryPage>
        <YStack gap={12} items="flex-start">
          <Paragraph role="alert" {...noteStyle} fontWeight="600">
            {describeLoadFailure(load.failure)}
          </Paragraph>
          <Button {...primaryButton} onPress={refetch}>
            Try again
          </Button>
        </YStack>
      </EmptyStoryPage>
    );
  }
  if (load.type !== "loaded" || !blocksKnown) {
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
function describeLoadFailure(failure: ApiFailure): string {
  return failure.type === "network"
    ? describeFailure(failure)
    : "Couldn’t load the story. Try again.";
}
