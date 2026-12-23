import type { ReactNode } from "react";
import { YStack, isWeb } from "tamagui";

import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { wordmarkPlace } from "../../client/logic/storyLayout";
import { PageScroll } from "./PageScroll";
import { Wordmark } from "./Wordmark";

/**
 * A centred column for pages with one short thing to say or do. The web puts the wordmark above it, in
 * the same place as on every other page.
 */
export function SimplePage({ children }: { children: ReactNode }) {
  const place = wordmarkPlace(useStoryLayout());

  return (
    <PageScroll>
      <YStack bg="background" grow={1}>
        {isWeb && (
          <YStack pl={place.left} pt={place.top}>
            <Wordmark />
          </YStack>
        )}
        <YStack p="5" pt={isWeb ? "8" : "5"} w="100%" items="center">
          <YStack gap="4" maxW="simplePage" w="100%">
            {children}
          </YStack>
        </YStack>
      </YStack>
    </PageScroll>
  );
}
