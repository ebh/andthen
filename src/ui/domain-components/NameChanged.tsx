import { Paragraph, YStack } from "tamagui";

import { keptNameNotice } from "../../client/logic/userName";
import type { RenameResponse } from "../../shared/api";
import { bodyTextStyle, noteStyle } from "../shell/textStyles";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { Opening } from "./Opening";

interface NameChangedProps {
  name: string;
  /** What the change did, in a sentence. */
  line: string;
  renamed: RenameResponse;
  attachResult: (node: unknown) => void;
}

/** What the change did, and the stories that could not take it. */
export function NameChanged({ name, line, renamed, attachResult }: NameChangedProps) {
  const { storiesWithNameTaken } = renamed;
  const notice = keptNameNotice(name, storiesWithNameTaken.length);

  return (
    <YStack gap="3">
      <Paragraph
        ref={attachResult}
        tabIndex={-1}
        outlineStyle="none"
        role="status"
        {...bodyTextStyle}
        fontWeight="600"
      >
        {line}
      </Paragraph>
      {notice !== null && <Paragraph {...bodyTextStyle}>{notice}</Paragraph>}
      {storiesWithNameTaken.map((story) => (
        <YStack key={story.storyId} pt="3" borderTopWidth={1} borderColor="soft">
          <Paragraph fontFamily="story" fontSize="lg" lineHeight="lg" numberOfLines={2}>
            <Opening
              text={story.opening}
              authorId={story.openingAuthorId}
              isMine={story.openingIsMine}
              removed={story.openingRemoved}
            />
          </Paragraph>
          <Paragraph {...noteStyle} color="muted">
            You’re still {story.displayName} here.
          </Paragraph>
        </YStack>
      ))}
      <BlocksLoadFailure
        hidesText={storiesWithNameTaken.some(
          (story) => !story.openingIsMine && story.openingRemoved !== true,
        )}
      />
    </YStack>
  );
}
