// The numeric Apple ID of the App Store Connect app; it is also `submit.production.ios.ascAppId`
// in `eas.json`, and anyone can read it from the app's public store address.
const IOS_APP_STORE_ID = "6846195400";

/** The address of the app's App Store page, which opens in the App Store app on an iPhone. */
export const IOS_APP_STORE_URL = `https://apps.apple.com/app/id${IOS_APP_STORE_ID}`;
