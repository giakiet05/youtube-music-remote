import { act, createElement } from 'react';

import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { ReactTestRenderer, create } from 'react-test-renderer';
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const settings: Record<string, unknown> = {
  mediaControls: false,
  ipAddress: 'player',
  port: '26539',
  connectionProfile: 0,
};
const enabled = jest.fn();
const publish = jest.fn();
const permission = jest.fn<() => Promise<{ granted: boolean }>>();
const start = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const stop = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
const open = jest.fn();
let status = { running: false, state: 'disabled' };
jest.mock('expo-notifications', () => ({
  requestPermissionsAsync: permission,
}));
jest.mock('jotai', () => ({
  useAtomValue: () => status,
  useSetAtom: () => publish,
}));
jest.mock('../configs', () => ({
  useSettingAtom: (key: string) => [settings[key], enabled],
}));
jest.mock('../native/remoteMedia', () => ({
  remoteMediaStatusAtom: {},
  startRemoteMedia: start,
  stopRemoteMedia: stop,
}));
jest.mock('react-native', () => ({
  View: 'View',
  Linking: { openSettings: open },
}));
jest.mock('react-native-paper', () => ({
  List: {
    Item: ({ right, ...props }: any) =>
      createElement('ListItem', props, right?.()),
  },
  Switch: 'Switch',
  Text: 'Text',
  Button: 'Button',
}));
const { RemoteMediaSettings } = jest.requireActual<
  typeof import('../components/Library/RemoteMediaSettings')
>('../components/Library/RemoteMediaSettings');
let tree: ReactTestRenderer;
/** Mounts the real opt-in UI with platform permission/service boundaries substituted. */
async function mount() {
  await act(async () => {
    tree = create(<RemoteMediaSettings />);
  });
}
beforeEach(() => {
  jest.clearAllMocks();
  settings.mediaControls = false;
  settings.ipAddress = 'player';
  status = { running: false, state: 'disabled' };
  permission.mockResolvedValue({ granted: true });
  start.mockResolvedValue({ running: true, state: 'connecting' });
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
});
test('denied notifications never start a service or persist enabled; recovery opens app settings', async () => {
  permission.mockResolvedValue({ granted: false });
  await mount();
  await act(async () =>
    tree.root.findByType('ListItem' as any).props.onPress()
  );
  expect(start).not.toHaveBeenCalled();
  expect(enabled).not.toHaveBeenCalledWith(true);
  expect(publish).toHaveBeenCalledWith(
    expect.objectContaining({ state: 'permissionDenied' })
  );
  status = { running: false, state: 'permissionDenied' };
  await act(async () => tree.update(<RemoteMediaSettings />));
  await act(async () => tree.root.findByType('Button' as any).props.onPress());
  expect(open).toHaveBeenCalledTimes(1);
});
test('only explicit granted enable starts selected profile and disable stops phone controls', async () => {
  await mount();
  expect(permission).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  await act(async () =>
    tree.root.findByType('Switch' as any).props.onValueChange(true)
  );
  expect(start).toHaveBeenCalledWith(
    expect.objectContaining({
      origin: 'http://player:26539',
      key: '["http://player:26539",0]',
    })
  );
  expect(enabled).toHaveBeenCalledWith(true);
  settings.mediaControls = true;
  await act(async () => tree.update(<RemoteMediaSettings />));
  await act(async () =>
    tree.root.findByType('ListItem' as any).props.onPress()
  );
  expect(stop).toHaveBeenCalledTimes(1);
  expect(enabled).toHaveBeenCalledWith(false);
});
test('missing player configuration does not prompt permission or start native networking', async () => {
  settings.ipAddress = '';
  await mount();
  await act(async () =>
    tree.root.findByType('ListItem' as any).props.onPress()
  );
  expect(permission).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  expect(publish).toHaveBeenCalledWith(
    expect.objectContaining({ state: 'error' })
  );
});
