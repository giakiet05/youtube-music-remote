import { requireOptionalNativeModule } from 'expo-modules-core';
import { atom } from 'jotai';
import { Platform } from 'react-native';

import {
  RemoteMediaConnection,
  RemoteMediaStatus,
  parseMediaStatus,
} from './mediaControlState';

/** Native bridge surface; the service owns its network and lifecycle independently of this bridge. */
type RemoteMediaModule = {
  start: (origin: string, device: string) => Promise<unknown>;
  stop: () => Promise<void>;
  getStatus: () => unknown;
};

export const remoteMediaStatusAtom = atom<RemoteMediaStatus>({
  running: false,
  state: 'disabled',
});

/** Resolves only the Android local module; web/iOS keep their existing player behavior.
 * @returns Installed module or null when a new native build is required.
 */
function module(): RemoteMediaModule | null {
  return Platform.OS === 'android'
    ? requireOptionalNativeModule<RemoteMediaModule>('PearRemoteMedia')
    : null;
}

/** Starts controls after a visible user opt-in or an enabled foreground resume.
 * @param connection Captured configured player/profile.
 * @returns Safe immediate service state; request/start failures reject to caller feedback.
 */
export async function startRemoteMedia(
  connection: RemoteMediaConnection
): Promise<RemoteMediaStatus> {
  const native = module();
  if (!native)
    return {
      running: false,
      state: 'unavailable',
      message:
        'Install the updated Android build to enable lock-screen controls.',
    };
  return parseMediaStatus(
    await native.start(connection.origin, connection.device)
  );
}

/** Disables phone controls without sending a stop or pause to the laptop.
 * @returns Promise settling once the native stop is requested.
 */
export async function stopRemoteMedia(): Promise<void> {
  await module()?.stop();
}

/** Reads last observed status; it never reads saved player credentials.
 * @returns Allowlisted state, including explicit notification dismissal.
 */
export function getRemoteMediaStatus(): RemoteMediaStatus {
  const native = module();
  return native
    ? parseMediaStatus(native.getStatus())
    : { running: false, state: 'unavailable' };
}
