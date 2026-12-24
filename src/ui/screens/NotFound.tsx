import { H2, Paragraph, YStack } from "tamagui";

import { RouteLink } from "../shell/RouteLink";
import { SimplePage } from "../shell/SimplePage";
import { bodyTextStyle, linkStyle, pageTitleStyle } from "../shell/textStyles";

const WORDS = {
  page: {
    title: "Nothing here",
    help: "There’s no page at this address. Check the link and try again.",
  },
  story: {
    title: "No story here",
    help: "There’s no story at this address. Check the link, or ask for it again.",
  },
} as const;

/** The page for an address the app has no page for, or whose story doesn't exist. */
export function NotFound({ missing = "page" }: { missing?: keyof typeof WORDS }) {
  const { title, help } = WORDS[missing];

  return (
    <SimplePage>
      <H2 {...pageTitleStyle}>{title}</H2>
      <Paragraph {...bodyTextStyle}>{help}</Paragraph>
      <YStack items="flex-start">
        <RouteLink href="/new-story" {...linkStyle}>
          Start a story
        </RouteLink>
      </YStack>
    </SimplePage>
  );
}
