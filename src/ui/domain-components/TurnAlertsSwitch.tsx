import { useId } from "react";
import { Label, Paragraph, Switch, XStack, YStack } from "tamagui";

import { turnAlertsMessages } from "../../client/platform/platformTurnAlertsMessages";
import { switchFlags, useTurnAlerts } from "../../client/services/turnAlerts";

const SWITCH_LABEL = "Notify me when it’s my turn";

/** The reader's switch for "your turn" notifications, or the reason there is none. */
export function TurnAlertsSwitch() {
  const { state, turnOn, turnOff } = useTurnAlerts();
  const switchId = useId();

  if (state.type === "unavailable") {
    return null;
  }
  if (state.type === "needs_install") {
    return turnAlertsMessages.needsInstall === null ? null : (
      <Paragraph color="muted">{turnAlertsMessages.needsInstall}</Paragraph>
    );
  }

  const { blocked, on, busy, failed } = switchFlags(state);

  return (
    <YStack gap="2" items="flex-start">
      <XStack items="center" gap="3">
        <Label htmlFor={switchId}>{SWITCH_LABEL}</Label>
        <Switch
          id={switchId}
          size="xl"
          native="mobile"
          nativeProps={{ accessibilityLabel: SWITCH_LABEL, disabled: blocked || busy }}
          checked={on}
          disabled={blocked || busy}
          onCheckedChange={(next) => {
            void (next ? turnOn() : turnOff());
          }}
        >
          <Switch.Thumb />
        </Switch>
      </XStack>
      {blocked && <Paragraph color="muted">{turnAlertsMessages.blocked}</Paragraph>}
      <Paragraph role="alert" color="error" minH="6">
        {failed ? (on ? turnAlertsMessages.turnOffFailed : turnAlertsMessages.turnOnFailed) : ""}
      </Paragraph>
    </YStack>
  );
}
