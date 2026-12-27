import { YStack } from "tamagui";

import { useStore } from "../../client/hooks/useStore";
import { CONTACT_EMAIL } from "../../client/logic/support";
import { dataDeletion } from "../../client/services/dataDeletion";
import { signOut } from "../../client/services/signOut";
import { AccountSetting } from "../domain-components/AccountSetting";
import { AppearanceSetting } from "../domain-components/AppearanceSetting";
import {
  DeleteDataGroup,
  DeleteDataQuestions,
  useDeleteData,
} from "../domain-components/DeleteData";
import { SuggestionsSetting } from "../domain-components/SuggestionsSetting";
import {
  SettingsGroup,
  SettingsLegalLink,
  SettingsMailLink,
  SettingsPage,
} from "../shell/SettingsPage";
import { DataDeleted } from "./DataDeleted";

/** `/settings`: the settings, or that a deletion is done, until the person leaves the page. */
export function Settings() {
  const deletion = useStore(dataDeletion);

  return (
    <>
      {deletion.type === "done" && !dataDeletion.wasLeft() ? (
        <DataDeleted account={deletion.account} apple={deletion.apple} />
      ) : (
        <SettingsGroups />
      )}
      {/* Removed only as the person goes to another page: what is above changes around it. */}
      <YStack ref={notePage} />
    </>
  );
}

// Outside the component, so that it runs as the marker comes and goes and not on each render.
function notePage(marker: unknown): void {
  if (marker === null) {
    dataDeletion.markLeft();
    signOut.markLeft();
  } else {
    dataDeletion.pageShown();
    signOut.pageShown();
  }
}

/** How the app looks, the account, what the user has agreed to, how to reach us, the policies, and deleting it all. */
function SettingsGroups() {
  const deleteData = useDeleteData();

  return (
    <>
      <SettingsPage>
        {/* First, because the groups below change height as they load, which would move its choices. */}
        <AppearanceSetting />
        <AccountSetting />
        <SuggestionsSetting />
        <SettingsGroup title="Help">
          <SettingsMailLink label="Questions or feedback?" address={CONTACT_EMAIL} />
        </SettingsGroup>
        <SettingsGroup title="Privacy and terms">
          <SettingsLegalLink id="privacy-policy" label="Privacy policy" />
          <SettingsLegalLink id="terms-of-service" label="Terms of service" />
        </SettingsGroup>
        <DeleteDataGroup deleteData={deleteData} />
      </SettingsPage>
      <DeleteDataQuestions deleteData={deleteData} />
    </>
  );
}
