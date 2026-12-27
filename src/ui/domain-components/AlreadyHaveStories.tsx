import { Paragraph, YStack, isWeb } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useStore } from "../../client/hooks/useStore";
import { signInWaitRanOut } from "../../client/services/signInWait";
import { RouteLink } from "../shell/RouteLink";
import { linkStyle, noteStyle } from "../shell/textStyles";

const UNDER_A_LINE = { mt: "4", pt: "4", borderTopWidth: 1, borderColor: "soft" } as const;
const ON_ONE_LINE = {
  flexDirection: "row",
  flexWrap: "wrap",
  items: "center",
  columnGap: "3",
} as const;

/**
 * The way to the stories of someone who has none here, whose account may hold some. Without it a
 * writer on a new device would see a page that looks as if their stories have gone.
 */
export function AlreadyHaveStories({ inline = false }: { inline?: boolean }) {
  const { isLoaded, isSignedIn } = useAccountSession();
  const waitRanOut = useStore(signInWaitRanOut);

  if (isSignedIn === true) {
    return null;
  }

  // Holds the height until Clerk has said who is here, so that nothing around it moves.
  return (
    <YStack minH={inline ? 48 : 65} items="flex-start" {...(inline ? ON_ONE_LINE : UNDER_A_LINE)}>
      {(isLoaded || waitRanOut) && (
        <>
          <Paragraph {...noteStyle} color="muted">
            Already have stories?
          </Paragraph>
          <RouteLink
            href="/sign-in"
            {...linkStyle}
            // Room for a finger, which leaves the words where they are.
            {...(isWeb && { py: "3", my: "-3" })}
          >
            Sign in
          </RouteLink>
        </>
      )}
    </YStack>
  );
}
