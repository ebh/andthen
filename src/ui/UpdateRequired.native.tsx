import { useAppUpdate } from "../client/platformAppUpdate";
import { UpdateRequiredScreen } from "./UpdateRequiredScreen";

/** Replaces the whole app once the Worker has refused this build's API level. */
export function UpdateRequired() {
  return <UpdateRequiredScreen {...useAppUpdate()} />;
}
