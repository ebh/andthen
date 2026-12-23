import { useLocalSearchParams } from "expo-router";
import { Button, Paragraph, Spinner, YStack } from "tamagui";
import { z } from "zod";

import type { ApiFailure } from "../../client/api/api";
import { describeFailure } from "../../client/logic/messages";
import { useBlocksAnswered } from "../../client/hooks/useBlocks";
import { useStory } from "../../client/hooks/useStory";
import { otherAuthorsIn } from "../../client/services/story";
import { normaliseStoryId } from "../../shared/validation";
import { JoinForm } from "../domain-components/JoinForm";
import { NotFound } from "./NotFound";
import { Rejoin } from "../domain-components/Rejoin";
import { SimplePage } from "../shell/SimplePage";
import { StoryBoard } from "../domain-components/StoryBoard";

const paramsSchema = z.object({ storyId: z.string() });

/** `/<id>`: a join form for non-participants, otherwise the story board. IDs are case-insensitive. */
export function Story() {
  const params = paramsSchema.safeParse(useLocalSearchParams());
  const storyId = params.success ? normaliseStoryId(params.data.storyId) : null;

  if (storyId === null) {
    return <NotFound />;
  }

  return <LoadedStory key={storyId} storyId={storyId} />;
}

function LoadedStory({ storyId }: { storyId: string }) {
  const { load, refetch } = useStory(storyId);

  const showsText = load.type === "loaded" || load.type === "left";
  const blocksKnown = useBlocksAnswered(showsText ? otherAuthorsIn(load) : null);

  if (load.type === "loading" || (showsText && !blocksKnown)) {
    return (
      <SimplePage>
        <YStack role="status" aria-label="Loading the story" items="flex-start">
          <Spinner color="primary" aria-label="Loading the story" />
        </YStack>
      </SimplePage>
    );
  }
  if (load.type === "not_found") {
    return <NotFound message="That story doesn’t exist. Check the link and try again." />;
  }
  if (load.type === "not_joined") {
    return (
      <SimplePage>
        <JoinForm storyId={storyId} onJoined={refetch} />
      </SimplePage>
    );
  }
  if (load.type === "left") {
    return (
      <SimplePage>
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
      <SimplePage>
        <Paragraph role="alert">{describeLoadFailure(load.failure)}</Paragraph>
        <Button size="xl" theme="brand" onPress={refetch}>
          Try again
        </Button>
      </SimplePage>
    );
  }

  return (
    <StoryBoard
      storyId={storyId}
      view={load.view}
      refreshFailed={load.refreshFailed}
      refetch={refetch}
    />
  );
}

// The generic message names nothing, so only a network failure, which already says what to do, keeps its own.
function describeLoadFailure(failure: ApiFailure): string {
  return failure.type === "network"
    ? describeFailure(failure)
    : "Couldn’t load the story. Try again.";
}
