/**
 * The store apps send no session token until #79 brings sign-in to them, so there is no account
 * to add the device user to. Renders nothing.
 */
export function AddDeviceUserOnLoad() {
  return null;
}
