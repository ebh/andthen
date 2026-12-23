import { useId } from "react";
import { Label, Paragraph, Switch, XStack, YStack, useTheme } from "tamagui";

import { turnAlertsMessages } from "../../client/platform/platformTurnAlertsMessages";
import { switchFlags, useTurnAlerts } from "../../client/services/turnAlerts";
import { smallNoteStyle } from "../shell/textStyles";

const SWITCH_LABEL = "Notify me when it’s my turn";

/** The reader's switch for "your turn" notifications, or the reason there is none. */
export function TurnAlertsSwitch({ compact = false }: { compact?: boolean }) {
  const { state, turnOn, turnOff } = useTurnAlerts();
  const switchId = useId();
  const theme = useTheme();

  if (state.type === "unavailable") {
    return null;
  }
  if (state.type === "needs_install") {
    return turnAlertsMessages.needsInstall === null ? null : (
      <Paragraph {...smallNoteStyle} color="muted" py={8}>
        {turnAlertsMessages.needsInstall}
      </Paragraph>
    );
  }

  const { blocked, on, busy, failed } = switchFlags(state);

  return (
    <YStack w="100%" justify="center" minH={compact ? 34 : 28} py={compact ? 5 : 0}>
      <XStack items="center" justify="space-between" gap={8}>
        <Label
          htmlFor={switchId}
          flex={1}
          fontSize={compact ? 15 : 16}
          lineHeight={compact ? "19px" : "22px"}
        >
          {SWITCH_LABEL}
        </Label>
        <Switch
          id={switchId}
          size="xl"
          scale={compact ? 0.8 : 1}
          native="mobile"
          nativeProps={{
            accessibilityLabel: SWITCH_LABEL,
            disabled: blocked || busy,
            trackColor: { true: theme.primary.val },
          }}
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
        <Paragraph {...smallNoteStyle} color="muted" mt={4}>
          {turnAlertsMessages.blocked}
        </Paragraph>
      )}
      {failed && (
        <Paragraph role="alert" {...smallNoteStyle} color="error" mt={4}>
          {on ? turnAlertsMessages.turnOffFailed : turnAlertsMessages.turnOnFailed}
        </Paragraph>
      )}
    </YStack>
  );
}
