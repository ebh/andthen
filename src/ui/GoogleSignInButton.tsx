import { useSSO } from "@clerk/expo/experimental";
import { useState } from "react";
import { Button, Paragraph, YStack } from "tamagui";

import { signInWithGoogle } from "../client/googleSignIn";

export function GoogleSignInButton() {
  const { startSSOFlow } = useSSO();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const press = (): void => {
    setBusy(true);
    setError(null);
    void (async () => {
      const outcome = await signInWithGoogle(startSSOFlow);
      setError(outcome.type === "failed" ? outcome.message : null);
      setBusy(false);
    })();
  };

  return (
    <YStack gap="2" w="100%">
      <Button size="xl" disabled={busy} onPress={press}>
        Continue with Google
      </Button>
      {error !== null && (
        <Paragraph role="alert" color="error">
          {error}
        </Paragraph>
      )}
    </YStack>
  );
}
