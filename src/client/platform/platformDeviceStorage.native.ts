import { Settings } from "react-native";
import { z } from "zod";

import type { DeviceStorage } from "../services/drafts";

const storedSchema = z.string().nullable().catch(null);

// iOS keeps these in the app's own `NSUserDefaults`: read at once, with no size limit, and gone when
// the app is deleted. Secure storage refuses values past about 2 KB.
export const deviceStorage: DeviceStorage = {
  read: (key) => storedSchema.parse(Settings.get(key)),
  write(key, value) {
    Settings.set({ [key]: value });
  },
};
