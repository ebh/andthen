import { useState } from "react";
import { Button, Form, H2, Paragraph, XStack } from "tamagui";

import { joinStory } from "../../client/api/api";
import { joinOutcome } from "../../client/logic/joinOutcome";
import {
  NAME_FAILURE_MESSAGES,
  describeFailure,
  describeNameProblem,
} from "../../client/logic/messages";
import { SIGN_IN_FROM_STORY } from "../../client/logic/signInPath";
import { nameIsSettled, nameStep, nameToSend, nameWasStale } from "../../client/logic/userName";
import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useUserName } from "../../client/hooks/useUserName";
import { storyAfterSignIn } from "../../client/services/storyAfterSignIn";
import { MAX_PARTICIPANTS } from "../../shared/validation";
import { NameField } from "./NameField";
import { RouteLink } from "../shell/RouteLink";
import { pageTitleStyle } from "../shell/textStyles";

interface JoinFormProps {
  storyId: string;
  /** Called after the join, or when the story's page has something else to show. */
  onJoined: () => void;
}

/**
 * What a browser that hasn't joined sees: no story text, only a join button, with a name field
 * while the user has no name. It may be a writer on a new device or after their session ended, so
 * it offers a sign-in too: joining would make them a second person in the story.
 */
export function JoinForm({ storyId, onJoined }: JoinFormProps) {
  const { load, reload } = useUserName();
  const { isSignedIn } = useAccountSession();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [full, setFull] = useState(false);
  const step = nameStep(load);

  const join = (): void => {
    const toSend = nameToSend(load, name);
    if (!toSend.ok) {
      setError(describeNameProblem(toSend.problem));
      return;
    }

    setSubmitting(true);
    setError(null);
    void (async () => {
      const result = await joinStory(storyId, toSend.request);
      setSubmitting(false);
      const outcome = joinOutcome(result);
      if (outcome.type !== "failed") {
        onJoined();
        return;
      }

      setFull(!outcome.canRetry);
      setError(describeFailure(outcome.failure, FAILURE_MESSAGES));
      if (nameWasStale(outcome.failure)) {
        reload();
      }
    })();
  };

  return (
    <Form
      onSubmit={join}
      gap="3"
      w="100%"
      p="6"
      theme="level2"
      bg="background"
      rounded="lg"
      borderWidth={1}
      borderColor="border-color"
    >
      <H2 {...pageTitleStyle}>Join this story</H2>
      {step === "ask" && (
        <Paragraph>Pick a name. Others will see it next to your passages.</Paragraph>
      )}
      <NameField load={load} reload={reload} value={name} onChange={setName} />
      <Form.Trigger asChild>
        <Button size="xl" theme="brand" disabled={submitting || full || !nameIsSettled(load)}>
          {submitting ? "Joining…" : "Join"}
        </Button>
      </Form.Trigger>
      <Paragraph role="alert" minH="6" color="error">
        {error}
      </Paragraph>
      {isSignedIn === false && (
        <XStack flexWrap="wrap" items="center" columnGap="2">
          <Paragraph color="muted">Already writing in this story?</Paragraph>
          <RouteLink
            href={SIGN_IN_FROM_STORY}
            onPress={() => {
              storyAfterSignIn.keep(storyId);
            }}
          >
            Sign in
          </RouteLink>
        </XStack>
      )}
    </Form>
  );
}

const FAILURE_MESSAGES = {
  ...NAME_FAILURE_MESSAGES,
  story_full: `This story is full (${MAX_PARTICIPANTS.toString()} writers).`,
};
