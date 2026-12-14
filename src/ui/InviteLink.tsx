import { useId, useState } from "react";
import { Platform, Share } from "react-native";
import { Button, Input, Label, Paragraph, YStack } from "tamagui";

import { shareContent } from "../client/inviteLink";
import { storeAppConnection } from "../client/storeAppConnection";

interface InviteLinkProps {
  url: string;
}

type CopyState = "idle" | "copied" | "failed";

/**
 * The story's address with a copy button, or in a store app a share button that opens the system
 * share sheet. Anyone with the link can join.
 */
export function InviteLink({ url }: InviteLinkProps) {
  const fieldId = useId();
  const [copyState, setCopyState] = useState<CopyState>("idle");

  const copy = async (): Promise<void> => {
    try {
      if (storeAppConnection === null) {
        await navigator.clipboard.writeText(url);
        setCopyState("copied");
      } else {
        await Share.share(shareContent(url, Platform.OS));
        setCopyState("idle");
      }
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <YStack gap="2" w="100%">
      <Label htmlFor={fieldId}>Invite link</Label>
      <Input id={fieldId} size="md" readOnly selectTextOnFocus value={url} />
      <Button
        size="xl"
        variant="outlined"
        onPress={() => {
          void copy();
        }}
      >
        {storeAppConnection === null ? "Copy link" : "Share link"}
      </Button>
      <YStack minH="6">
        <Paragraph role="status">{copyState === "copied" ? "Link copied." : ""}</Paragraph>
        <Paragraph role="alert" color="error">
          {copyState === "failed"
            ? storeAppConnection === null
              ? "Couldn’t copy. Select the link and copy it yourself."
              : "Couldn’t open the share sheet. Try again."
            : ""}
        </Paragraph>
      </YStack>
    </YStack>
  );
}
