import { useEffect, useRef } from 'react';

import { useSetAtom } from 'jotai';
import { AppState, Platform } from 'react-native';

import { useSettingAtom } from '@/configs';
import { DEFAULT_SETTINGS } from '@/constants/defaultSettings';
import { mediaConnection } from '@/native/mediaControlState';
import {
  getRemoteMediaStatus,
  remoteMediaStatusAtom,
  startRemoteMedia,
  stopRemoteMedia,
} from '@/native/remoteMedia';

/** Keeps the native controller configured while the app is foregrounded, without owning its lifetime.
 * @param initialized Whether stored app settings are initialized.
 * @returns Nothing; native controls continue after this hook's JavaScript is suspended.
 */
export function useRemoteMedia(initialized: boolean) {
  const [enabled, setEnabled] = useSettingAtom('mediaControls');
  const [host] = useSettingAtom('ipAddress');
  const [port] = useSettingAtom('port');
  const [profile] = useSettingAtom('connectionProfile');
  const publish = useSetAtom(remoteMediaStatusAtom);
  const revision = useRef(0);

  useEffect(() => {
    if (!initialized || Platform.OS !== 'android') return;
    const expected = ++revision.current;
    let disposed = false;
    let starting = false;

    /** Synchronizes an enabled foreground connection, honoring a notification's explicit stop.
     * @returns Promise; failures become safe settings feedback instead of unhandled rejections.
     */
    const synchronize = async () => {
      if (disposed || starting || AppState.currentState !== 'active') return;
      starting = true;
      try {
        if (!enabled) {
          await stopRemoteMedia();
          if (!disposed) publish({ running: false, state: 'disabled' });
          return;
        }
        const current = getRemoteMediaStatus();
        if (current.userStopped) {
          if (!disposed) {
            setEnabled(false);
            publish({ running: false, state: 'disabled' });
          }
          return;
        }
        const connection = mediaConnection(
          host,
          port || DEFAULT_SETTINGS.port,
          profile
        );
        if (!connection) {
          await stopRemoteMedia();
          if (!disposed)
            publish({
              running: false,
              state: 'error',
              message:
                'Configure a player before enabling lock-screen controls.',
            });
          return;
        }
        const status = await startRemoteMedia(connection);
        if (!disposed && revision.current === expected) {
          publish(status);
          if (!status.running && status.state === 'permissionDenied')
            setEnabled(false);
        }
      } catch {
        if (!disposed && revision.current === expected)
          publish({
            running: false,
            state: 'error',
            message: 'Unable to start media controls. Open the app and retry.',
          });
      } finally {
        starting = false;
      }
    };

    /** Publishes native service feedback while this UI is visible; it never drives background playback.
     * @returns Nothing; native protocol errors are redacted to a stable message.
     */
    const observe = () => {
      if (AppState.currentState !== 'active' || disposed || !enabled) return;
      try {
        const status = getRemoteMediaStatus();
        publish(status);
        if (status.userStopped) setEnabled(false);
      } catch {
        publish({
          running: false,
          state: 'error',
          message: 'Could not read media controls status.',
        });
      }
    };
    void synchronize();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void synchronize();
    });
    const interval = setInterval(observe, 2000);
    return () => {
      disposed = true;
      subscription.remove();
      clearInterval(interval);
    };
  }, [initialized, enabled, host, port, profile, publish, setEnabled]);
}
