import { useStore } from "../../client/hooks/useStore";
import { APPEARANCE_CHOICES, appearanceFrom } from "../../client/logic/appearance";
import { appearanceSetting } from "../../client/services/appearanceSetting";
import { SettingsChoice, SettingsGroup } from "../shell/SettingsPage";

const TITLE = "Appearance";

/** Where someone makes the app light or dark on this device, or leaves that to the system. */
export function AppearanceSetting() {
  return (
    <SettingsGroup title={TITLE}>
      <SettingsChoice
        label={TITLE}
        choices={APPEARANCE_CHOICES}
        chosen={useStore(appearanceSetting)}
        onChoose={(value) => {
          appearanceSetting.choose(appearanceFrom(value));
        }}
      />
    </SettingsGroup>
  );
}
