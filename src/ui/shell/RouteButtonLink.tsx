import { Paragraph, XStack, YStack } from "tamagui";

import { BUTTON_CORNER, buttonTextStyle } from "./buttonStyles";
import { RouteRowLink } from "./RouteRowLink";

interface RouteButtonLinkProps {
  href: string;
  children: string;
  /** Filled for a page's main action, outlined where something else on the page matters more. */
  look?: "filled" | "outlined";
}

const LOOKS = {
  filled: { bg: "primary", borderColor: "primary", color: "on-primary" },
  outlined: { bg: "transparent", borderColor: "border-color", color: "color" },
} as const;

/** A link to a route that carries a page's main action, so it has the size and weight of a button. */
export function RouteButtonLink({ href, children, look = "filled" }: RouteButtonLinkProps) {
  const { color, ...box } = LOOKS[look];

  return (
    <XStack>
      <RouteRowLink href={href} isButton>
        <YStack
          minH={48}
          px={20}
          py={8}
          items="center"
          justify="center"
          rounded={BUTTON_CORNER}
          borderWidth={1}
          {...box}
        >
          <Paragraph {...buttonTextStyle} color={color} text="center">
            {children}
          </Paragraph>
        </YStack>
      </RouteRowLink>
    </XStack>
  );
}
