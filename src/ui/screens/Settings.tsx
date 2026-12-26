import { SuggestionsSetting } from "../domain-components/SuggestionsSetting";
import { SettingsGroup, SettingsLegalLink, SettingsPage } from "../shell/SettingsPage";

/** `/settings`: what the user has agreed to, and the policies. */
export function Settings() {
  return (
    <SettingsPage>
      <SuggestionsSetting />
      <SettingsGroup title="Privacy and terms">
        <SettingsLegalLink id="privacy-policy" label="Privacy policy" />
        <SettingsLegalLink id="terms-of-service" label="Terms of service" />
      </SettingsGroup>
    </SettingsPage>
  );
}
