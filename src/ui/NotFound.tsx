import { H2, Paragraph, YStack } from "tamagui";

import { SimplePage } from "./SimplePage";
import { RouteLink } from "./RouteLink";
import { pageTitleStyle } from "./textStyles";

interface NotFoundProps {
  message?: string;
}

/** The page for any URL the app has no page for, or a story that doesn't exist. */
export function NotFound({ message = "There’s nothing at this address." }: NotFoundProps) {
  return (
    <SimplePage>
      <YStack gap="3" items="flex-start">
        <H2 {...pageTitleStyle}>Not found</H2>
        <Paragraph>{message}</Paragraph>
        <RouteLink href="/">Start a new story</RouteLink>
      </YStack>
    </SimplePage>
  );
}
