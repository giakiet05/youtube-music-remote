import { useState } from 'react';

import { requestPermissionsAsync } from 'expo-notifications';
import { useAtomValue, useSetAtom } from 'jotai';
import { Linking, View } from 'react-native';
import { Button, List, Switch, Text } from 'react-native-paper';

import { useSettingAtom } from '@/configs';
import { DEFAULT_SETTINGS } from '@/constants/defaultSettings';
import { mediaConnection } from '@/native/mediaControlState';
import {
  remoteMediaStatusAtom,
  startRemoteMedia,
  stopRemoteMedia,
} from '@/native/remoteMedia';

/** Offers explicit metadata visibility/background-control opt-in and handles denied notifications.
 * @returns The existing settings-style row with service state and recovery actions.
 */
export function RemoteMediaSettings() {
  const [enabled, setEnabled] = useSettingAtom('mediaControls');
  const [host] = useSettingAtom('ipAddress');
  const [port] = useSettingAtom('port');
  const [profile] = useSettingAtom('connectionProfile');
  const status = useAtomValue(remoteMediaStatusAtom);
  const publish = useSetAtom(remoteMediaStatusAtom);
  const [busy, setBusy] = useState(false);

  /** Applies a visible user choice, asking only for the existing notification permission.
   * @returns Promise; service/permission failures are shown without exposing native errors.
   */
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (enabled) {
        await stopRemoteMedia();
        setEnabled(false);
        publish({ running: false, state: 'disabled' });
        return;
      }
      const connection = mediaConnection(
        host,
        port || DEFAULT_SETTINGS.port,
        profile
      );
      if (!connection) {
        publish({
          running: false,
          state: 'error',
          message: 'Configure a player connection first.',
        });
        return;
      }
      const permission = await requestPermissionsAsync();
      if (!permission.granted) {
        publish({
          running: false,
          state: 'permissionDenied',
          message: 'Allow notifications to enable lock-screen controls.',
        });
        return;
      }
      const result = await startRemoteMedia(connection);
      publish(result);
      if (result.running) setEnabled(true);
    } catch {
      publish({
        running: false,
        state: 'error',
        message: 'Could not enable media controls. Open the app and retry.',
      });
    } finally {
      setBusy(false);
    }
  };
  /** Reconnects the captured selected player and reports any configuration failure safely.
   * @returns Promise; does not change notification permission or laptop playback.
   */
  const reconnect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const connection = mediaConnection(
        host,
        port || DEFAULT_SETTINGS.port,
        profile
      );
      if (connection) publish(await startRemoteMedia(connection));
    } catch {
      publish({
        running: false,
        state: 'error',
        message: 'Reconnect failed. Check Pear Desktop.',
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View>
      <List.Item
        title='Lock-screen and notification controls'
        description='Control Pear while your phone is locked. Track metadata is visible on the lock screen; audio stays on the laptop.'
        descriptionNumberOfLines={3}
        onPress={toggle}
        disabled={busy}
        right={() => (
          <Switch
            value={enabled}
            disabled={busy}
            onValueChange={() => {
              void toggle();
            }}
            accessibilityLabel='Enable lock-screen media controls'
          />
        )}
      />
      {status.state !== 'disabled' && (
        <Text
          style={{ marginHorizontal: 16, marginBottom: 8 }}
          accessibilityLiveRegion='polite'
        >
          {status.message || status.state}
        </Text>
      )}
      {status.state === 'permissionDenied' && (
        <Button
          onPress={() => {
            void Linking.openSettings();
          }}
        >
          Notification settings
        </Button>
      )}
      {enabled &&
        (status.state === 'error' || status.state === 'disconnected') && (
          <Button disabled={busy} onPress={reconnect}>
            Reconnect controls
          </Button>
        )}
    </View>
  );
}
