import { YStack } from "tamagui";

import { CONTACT_EMAIL } from "../../client/logic/support";
import { signOut } from "../../client/services/signOut";
import { AccountSetting } from "../domain-components/AccountSetting";
import { SuggestionsSetting } from "../domain-components/SuggestionsSetting";
import {
  SettingsGroup,
  SettingsLegalLink,
  SettingsMailLink,
  SettingsPage,
} from "../shell/SettingsPage";

/** `/settings`: the account, what the user has agreed to, how to reach us, and the policies. */
export function Settings() {
  return (
    <>
      <SettingsPage>
        <AccountSetting />
        <SuggestionsSetting />
        <SettingsGroup title="Help">
          <SettingsMailLink label="Questions or feedback?" address={CONTACT_EMAIL} />
        </SettingsGroup>
        <SettingsGroup title="Privacy and terms">
          <SettingsLegalLink id="privacy-policy" label="Privacy policy" />
          <SettingsLegalLink id="terms-of-service" label="Terms of service" />
        </SettingsGroup>
      </SettingsPage>
      <YStack ref={notePage} />
    </>
  );
}

// Outside the component, so that it runs as the marker comes and goes and not on each render.
function notePage(marker: unknown): void {
  if (marker === null) {
    signOut.markLeft();
  } else {
    signOut.pageShown();
  }
}
