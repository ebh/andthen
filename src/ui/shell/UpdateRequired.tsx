import { useUpdateRequired } from "../../client/platform/platformUpdateRequired";
import { UpdateRequiredScreen } from "./UpdateRequiredScreen";

/** Replaces the whole app once the Worker has refused this build's API level. */
export function UpdateRequired() {
  return <UpdateRequiredScreen {...useUpdateRequired()} />;
}
