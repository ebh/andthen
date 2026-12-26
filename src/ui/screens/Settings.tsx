import { CONTACT_EMAIL } from "../../client/logic/support";
import { SuggestionsSetting } from "../domain-components/SuggestionsSetting";
import {
  SettingsGroup,
  SettingsLegalLink,
  SettingsMailLink,
  SettingsPage,
} from "../shell/SettingsPage";

/** `/settings`: what the user has agreed to, how to reach us, and the policies. */
export function Settings() {
  return (
    <SettingsPage>
      <SuggestionsSetting />
      <SettingsGroup title="Help">
        <SettingsMailLink label="Questions or feedback?" address={CONTACT_EMAIL} />
      </SettingsGroup>
      <SettingsGroup title="Privacy and terms">
        <SettingsLegalLink id="privacy-policy" label="Privacy policy" />
        <SettingsLegalLink id="terms-of-service" label="Terms of service" />
      </SettingsGroup>
    </SettingsPage>
  );
}
