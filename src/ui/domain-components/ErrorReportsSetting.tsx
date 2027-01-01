import { useStore } from "../../client/hooks/useStore";
import { errorReportsContent } from "../../client/logic/errorReportsText";
import { ERROR_REPORTS_REACH } from "../../client/platform/platformErrorReportsReach";
import { errorReportsSetting } from "../../client/services/errorReportsSetting";
import { SettingsGroup, SettingsSwitch } from "../shell/SettingsPage";

/** Where someone stops this device sending error reports, or lets it send them again. */
export function ErrorReportsSetting() {
  const choice = useStore(errorReportsSetting);

  return (
    <SettingsGroup
      title="Error reports"
      content={errorReportsContent(choice, ERROR_REPORTS_REACH)}
      linkFirst
    >
      <SettingsSwitch
        label="Send error reports"
        isOn={choice.isOn}
        onChange={errorReportsSetting.choose}
      />
    </SettingsGroup>
  );
}
