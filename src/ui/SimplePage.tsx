import type { ReactNode } from "react";
import { YStack } from "tamagui";

import { PageScroll } from "./PageScroll";
import { Wordmark } from "./Wordmark";

/** A centred column for pages with one short thing to say or do. The web puts the wordmark above it. */
export function SimplePage({ children }: { children: ReactNode }) {
  return (
    <PageScroll>
      <YStack bg="background" grow={1} p="5">
        <YStack gap="8" maxW="simplePage" w="100%" self="center">
          <Wordmark />
          <YStack gap="4">{children}</YStack>
        </YStack>
      </YStack>
    </PageScroll>
  );
}
