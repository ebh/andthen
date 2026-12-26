import { useNavigation } from "expo-router";
import { useState } from "react";

import { useStore } from "../../client/hooks/useStore";
import {
  TALLEST_VIEWS,
  outcomeText,
  suggestionsSettingView,
} from "../../client/logic/suggestionsSetting";
import { onScreenReturn } from "../../client/services/screenReturn";
import { suggestionsSetting } from "../../client/services/suggestionsSetting";
import { SettingsGroup } from "../shell/SettingsPage";

/** Where someone who agreed to AI suggestions takes that back. */
export function SuggestionsSetting() {
  const navigation = useNavigation();
  const [visit] = useState(() =>
    suggestionsSetting.visit((listener) => onScreenReturn(navigation, listener)),
  );
  const setting = useStore(visit);
  const view = suggestionsSettingView(setting);
  // A visit that opens knowing the user has not agreed has only that to show, and stays short.
  const [canChange, setCanChange] = useState(setting.type !== "notAgreed");
  if (!canChange && setting.type !== "notAgreed") {
    setCanChange(true);
  }

  return (
    <SettingsGroup
      title="AI suggestions"
      content={view}
      roomFor={canChange ? TALLEST_VIEWS : []}
      onAction={async () => {
        const run =
          view.action?.press === "retry" ? suggestionsSetting.retry : suggestionsSetting.stop;
        const outcome = await run();

        return outcome === null ? null : outcomeText(outcome);
      }}
    />
  );
}
