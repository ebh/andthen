import { useId } from "react";
import { Input, Label, YStack } from "tamagui";

import { ShareLinkButton } from "./ShareLinkButton";

interface InviteLinkProps {
  url: string;
}

/**
 * The story's address with a button to copy it, or in a store app to share it. Anyone with the
 * link can join.
 */
export function InviteLink({ url }: InviteLinkProps) {
  const fieldId = useId();

  return (
    <YStack gap="2" w="100%">
      <Label htmlFor={fieldId}>Invite link</Label>
      <Input
        id={fieldId}
        size="lg"
        aria-label="Invite link"
        readOnly
        selectTextOnFocus
        value={url}
      />
      <ShareLinkButton url={url} />
    </YStack>
  );
}
