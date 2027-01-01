import { withTamagui } from "@tamagui/cli/metro";
import { getPostHogExpoConfig } from "posthog-react-native/metro";

export default withTamagui(getPostHogExpoConfig(import.meta.dirname));
