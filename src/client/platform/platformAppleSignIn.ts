import { Platform } from "react-native";

/**
 * Whether the sign-in page offers Apple's native sign-in: on iOS only, because Android has no rule
 * that asks for it. Every iOS version the app installs on has it, so the device is not asked.
 */
export const offersAppleSignIn = Platform.OS === "ios";
