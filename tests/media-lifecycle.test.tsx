import { act } from 'react';

import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { ReactTestRenderer, create } from 'react-test-renderer';

import type { RemoteMediaStatus } from '../native/mediaControlState';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const settings: Record<string, unknown> = {
  mediaControls: true,
  ipAddress: 'player-a',
  port: '26539',
  connectionProfile: 0,
};
const setEnabled = jest.fn<(value: unknown) => void>();
const noopSetter = jest.fn();
const publish = jest.fn();
const nativeStart =
  jest.fn<(connection: unknown) => Promise<RemoteMediaStatus>>();
const nativeStop = jest.fn<() => Promise<void>>();
const nativeStatus = jest.fn<() => RemoteMediaStatus>();
const appState: {
  currentState: string;
  listener?: (state: string) => void;
  addEventListener: unknown;
} = {
  currentState: 'active',
  addEventListener: (_type: string, listener: (state: string) => void) => {
    appState.listener = listener;
    return { remove: jest.fn() };
  },
};
jest.mock('../configs', () => ({
  useSettingAtom: (key: string) => [
    settings[key],
    key === 'mediaControls' ? setEnabled : noopSetter,
  ],
}));
jest.mock('jotai', () => ({ useSetAtom: () => publish }));
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: appState,
}));
jest.mock('../native/remoteMedia', () => ({
  remoteMediaStatusAtom: {},
  startRemoteMedia: nativeStart,
  stopRemoteMedia: nativeStop,
  getRemoteMediaStatus: nativeStatus,
}));
const { useRemoteMedia } = jest.requireActual<
  typeof import('../hooks/useRemoteMedia')
>('../hooks/useRemoteMedia');
let tree: ReactTestRenderer | undefined;

/** Exercises the real synchronization hook without owning a native service lifetime. */
function Probe() {
  useRemoteMedia(true);
  return null;
}

/** Flushes React effects after source settings are changed by the fixture. */
async function render() {
  await act(async () => {
    if (tree)
      tree.update((<Probe />) as unknown as Parameters<typeof create>[0]);
    else tree = create((<Probe />) as unknown as Parameters<typeof create>[0]);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  settings.mediaControls = true;
  settings.ipAddress = 'player-a';
  settings.connectionProfile = 0;
  appState.currentState = 'active';
  nativeStart.mockResolvedValue({ running: true, state: 'connecting' });
  nativeStop.mockResolvedValue(undefined);
  nativeStatus.mockReturnValue({
    running: true,
    state: 'connected',
    userStopped: false,
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree?.unmount());
  tree = undefined;
  jest.useRealTimers();
});

test('explicitly disabled controls stop only the phone service', async () => {
  settings.mediaControls = false;
  await render();
  expect(nativeStop).toHaveBeenCalledTimes(1);
  expect(nativeStart).not.toHaveBeenCalled();
});

test('enabled controls capture the current player/profile', async () => {
  await render();
  expect(nativeStart).toHaveBeenCalledWith({
    origin: 'http://player-a:26539',
    device: 'Player 1 · player-a',
    key: '["http://player-a:26539",0]',
  });
  settings.ipAddress = 'player-b';
  settings.connectionProfile = 1;
  await render();
  expect(nativeStart).toHaveBeenLastCalledWith({
    origin: 'http://player-b:26539',
    device: 'Player 2 · player-b',
    key: '["http://player-b:26539",1]',
  });
});

test('background/unmounted React never stops the independent native service', async () => {
  appState.currentState = 'background';
  await render();
  expect(nativeStart).not.toHaveBeenCalled();
  await act(async () => {
    appState.currentState = 'active';
    appState.listener?.('active');
  });
  expect(nativeStart).toHaveBeenCalledTimes(1);
  await act(async () => {
    appState.currentState = 'background';
    appState.listener?.('background');
  });
  await act(async () => tree?.unmount());
  tree = undefined;
  expect(nativeStop).not.toHaveBeenCalled();
});

test('a notification disconnect is honored instead of silently restarting controls', async () => {
  nativeStatus.mockReturnValue({
    running: false,
    state: 'disabled',
    userStopped: true,
  });
  await render();
  expect(setEnabled).toHaveBeenCalledWith(false);
  expect(nativeStart).not.toHaveBeenCalled();
});

test('permission denial disables the persisted opt-in and exposes actionable state', async () => {
  nativeStart.mockResolvedValue({ running: false, state: 'permissionDenied' });
  await render();
  expect(setEnabled).toHaveBeenCalledWith(false);
  expect(publish).toHaveBeenCalledWith({
    running: false,
    state: 'permissionDenied',
  });
});

test('late status from a previous player cannot overwrite the selected player', async () => {
  let finish!: (value: RemoteMediaStatus) => void;
  nativeStart.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  await render();
  settings.ipAddress = 'player-b';
  nativeStart.mockResolvedValue({
    running: true,
    state: 'connected',
    device: 'Player B',
  });
  await render();
  await act(async () =>
    finish({ running: true, state: 'connected', device: 'Player A' })
  );
  expect(publish).not.toHaveBeenCalledWith(
    expect.objectContaining({ device: 'Player A' })
  );
  expect(publish).toHaveBeenLastCalledWith(
    expect.objectContaining({ device: 'Player B' })
  );
});

test('foreground status observation handles native stop and malformed bridge failures', async () => {
  jest.useFakeTimers();
  await render();
  nativeStatus.mockReturnValue({
    running: false,
    state: 'disabled',
    userStopped: true,
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(2000);
  });
  expect(setEnabled).toHaveBeenCalledWith(false);
  nativeStatus.mockImplementation(() => {
    throw new Error('Native bridge unavailable');
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(2000);
  });
  expect(publish).toHaveBeenLastCalledWith({
    running: false,
    state: 'error',
    message: 'Could not read media controls status.',
  });
});
