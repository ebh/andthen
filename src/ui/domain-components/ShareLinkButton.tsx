import { useState } from "react";
import { Button, Paragraph, YStack } from "tamagui";

import {
  shareLink,
  shareLinkFailedMessage,
  shareLinkLabel,
} from "../../client/platform/platformShareLink";

type ShareState = "idle" | "copied" | "failed";

/**
 * A button that copies a link to the clipboard in the browser, or opens the system share sheet in
 * a store app, and says when it could not.
 */
export function ShareLinkButton({ url }: { url: string }) {
  const [shareState, setShareState] = useState<ShareState>("idle");

  const share = async (): Promise<void> => {
    try {
      const { copied } = await shareLink(url);
      setShareState(copied ? "copied" : "idle");
    } catch {
      setShareState("failed");
    }
  };

  return (
    <>
      <Button
        size="xl"
        variant="outlined"
        onPress={() => {
          void share();
        }}
      >
        {shareLinkLabel}
      </Button>
      <YStack>
        {/* Overlays the alert's reserved row, so showing it moves nothing. */}
        <Paragraph role="status" position="absolute" t={0}>
          {shareState === "copied" ? "Link copied." : ""}
        </Paragraph>
        <Paragraph role="alert" minH="6" color="error">
          {shareState === "failed" ? shareLinkFailedMessage : ""}
        </Paragraph>
      </YStack>
    </>
  );
}
