import { useUserName } from "../../client/hooks/useUserName";
import { nameSettingView } from "../../client/logic/userName";
import { SettingsGroup, SettingsRouteLink } from "../shell/SettingsPage";

/** The name filled in for the user in their next story, and the way to change it. */
export function NameSetting() {
  const { load } = useUserName();

  return (
    <SettingsGroup title="Your name" content={nameSettingView(load)}>
      <SettingsRouteLink href="/change-name" label="Change your name" />
    </SettingsGroup>
  );
}
