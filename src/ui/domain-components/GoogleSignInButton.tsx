import { useSSO } from "@clerk/expo/experimental";
import { useState } from "react";
import { Button, Paragraph, YStack } from "tamagui";

import { signInWithGoogle } from "../../client/services/googleSignIn";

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
      <Button size="xl" variant="outlined" disabled={busy} onPress={press}>
        {busy ? "Signing in…" : "Continue with Google"}
      </Button>
      <Paragraph role="alert" color="error" minH="6">
        {error ?? ""}
      </Paragraph>
    </YStack>
  );
}
