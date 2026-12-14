import { Label, Paragraph, Switch, XStack, YStack } from "tamagui";

import { switchFlags, useTurnAlerts } from "../client/turnAlerts";

/** The writer's switch for "your turn" notifications in the app, or nothing where they can't come. */
export function TurnAlertsSwitch() {
  const { state, turnOn, turnOff } = useTurnAlerts();

  if (state.type === "unavailable" || state.type === "needs_install") {
    return null;
  }

  const { blocked, on, busy, failed } = switchFlags(state);

  return (
    <YStack gap="2" items="flex-start">
      <XStack items="center" gap="3">
        <Label>Notify me when it’s my turn</Label>
        <Switch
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
        <Paragraph color="muted">
          Notifications are off for this app. Turn them on in Settings, under Notifications.
        </Paragraph>
      )}
      <Paragraph role="alert" color="error" minH="6">
        {failed
          ? on
            ? "Notifications couldn’t be turned off. Check your connection and try again."
            : "Notifications couldn’t be turned on. Check your connection and try again."
          : ""}
      </Paragraph>
    </YStack>
  );
}
