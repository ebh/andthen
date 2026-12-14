import { useId } from "react";
import { Label, Paragraph, Switch, XStack, YStack } from "tamagui";

import { switchFlags, useTurnAlerts } from "../client/turnAlerts";

/** The reader's switch for "your turn" notifications, or the reason there is none. */
export function TurnAlertsSwitch() {
  const { state, turnOn, turnOff } = useTurnAlerts();
  const switchId = useId();

  if (state.type === "unavailable") {
    return null;
  }
  if (state.type === "needs_install") {
    return (
      <Paragraph color="muted">
        To get notified, add this app to your Home Screen: tap Share (under ⋯ on newer iPhones),
        then Add to Home Screen.
      </Paragraph>
    );
  }

  const { blocked, on, busy, failed } = switchFlags(state);

  return (
    <YStack gap="2" items="flex-start">
      <XStack items="center" gap="3">
        <Label htmlFor={switchId}>Notify me when it’s my turn</Label>
        <Switch
          id={switchId}
          size="xl"
          checked={on}
          disabled={blocked || busy}
          onCheckedChange={(next) => {
            void (next ? turnOn() : turnOff());
          }}
        >
          <Switch.Thumb />
        </Switch>
      </XStack>
      {blocked && (
        <Paragraph color="muted">Notifications are blocked in this browser’s settings.</Paragraph>
      )}
      <Paragraph role="alert" color="error" minH="6">
        {failed
          ? on
            ? "Notifications couldn’t be turned off in this browser. Try again."
            : "Notifications couldn’t be turned on in this browser. Try again."
          : ""}
      </Paragraph>
    </YStack>
  );
}
