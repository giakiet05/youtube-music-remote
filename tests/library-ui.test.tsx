import { Fragment, ReactElement, act, createElement } from 'react';

import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { ReactTestRenderer, create } from 'react-test-renderer';

import type { LibraryTrack } from '../schemas/librarySchema';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const push = jest.fn();
const reset = jest.fn();
const play = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
const connection = {
  scope: '["http://player",0]',
  enabled: true,
  service: { play },
};
const query = {
  data: undefined as unknown,
  isPending: false,
  isError: false,
  isFetching: false,
  isRefetching: false,
  isFetchingNextPage: false,
  isFetchNextPageError: false,
  hasNextPage: false,
  error: undefined as unknown,
  refetch: jest.fn(),
  fetchNextPage: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
};
const playerGet =
  jest.fn<(path: string) => Promise<{ status: number; data: unknown }>>();
jest.mock('expo-router', () => ({
  router: { push },
  useLocalSearchParams: () => ({ id: 'PL_test', title: 'Test playlist' }),
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ resetQueries: reset, setQueryData: jest.fn() }),
}));
jest.mock('../hooks/useLibrary', () => ({
  useLibraryConnection: () => connection,
  useLibraryPlaylists: () => query,
  useLibraryTracks: () => query,
}));
jest.mock('../configs', () => ({ api: () => ({ get: playerGet }) }));
jest.mock('../utils', () => ({ goBack: jest.fn() }));
jest.mock('react-native', () => ({
  View: 'View',
  Image: 'Image',
  FlatList: ({
    data,
    renderItem,
    ListEmptyComponent,
    ListFooterComponent,
    ...props
  }: any) =>
    createElement(
      'FlatList',
      props,
      data.length
        ? data.map((item: any, index: number) =>
            createElement(Fragment, { key: index }, renderItem({ item }))
          )
        : ListEmptyComponent,
      ListFooterComponent
    ),
}));
jest.mock('react-native-paper', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Button: 'Button',
  Text: 'Text',
  Appbar: {
    Header: 'Header',
    BackAction: 'BackAction',
    Content: 'Content',
    Action: 'Action',
  },
  List: { Item: 'ListItem', Icon: 'ListIcon' },
}));

const Library = jest.requireActual<typeof import('../app/library/index')>(
  '../app/library/index'
).default;
const Playlist = jest.requireActual<typeof import('../app/library/[id]')>(
  '../app/library/[id]'
).default;
let tree: ReactTestRenderer;
const row: LibraryTrack = {
  videoId: 'abcdefghijk',
  title: 'Duplicate',
  subtitle: 'Artist',
  duration: '2:00',
  index: 42,
  playable: true,
  thumbnails: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(query, {
    data: undefined,
    isPending: false,
    isError: false,
    isFetching: false,
    isRefetching: false,
    hasNextPage: false,
    isFetchNextPageError: false,
    error: undefined,
  });
  connection.enabled = true;
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  jest.useRealTimers();
});

/** Mounts a screen while flushing React effects.
 * @param element Screen under test.
 * @returns Promise resolving once the tree is ready.
 */
async function mount(element: ReactElement) {
  await act(async () => {
    tree = create(element as unknown as Parameters<typeof create>[0]);
  });
}

/** Collects visible text from the test renderer.
 * @returns Serialized screen text/props for user-visible assertions.
 */
function text() {
  return JSON.stringify(tree.toJSON());
}

test('library opens a playlist without issuing playback and de-duplicates repeated metadata', async () => {
  const item = {
    id: 'PL_test',
    title: 'Test playlist',
    subtitle: '2 songs',
    thumbnails: [],
  };
  query.data = { pages: [{ items: [item] }, { items: [item] }] };
  await mount(<Library />);
  const rows = tree.root.findAllByType('ListItem' as any);
  expect(rows).toHaveLength(1);
  await act(async () => rows[0].props.onPress());
  expect(push).toHaveBeenCalledWith({
    pathname: '/library/[id]',
    params: { id: 'PL_test', title: 'Test playlist' },
  });
  expect(play).not.toHaveBeenCalled();
});

test('shows loading, empty, unsupported API, retry and missing connection states', async () => {
  query.isPending = true;
  await mount(<Library />);
  expect(text()).toContain('Loading playlists');
  query.isPending = false;
  await act(async () => tree.update(<Library />));
  expect(text()).toContain('No playlists found');
  query.isError = true;
  query.error = { isAxiosError: true, response: { status: 404 } };
  await act(async () => tree.update(<Library />));
  expect(text()).toContain('enhanced Pear Desktop');
  const retry = tree.root
    .findAllByType('Button' as any)
    .find((item) => item.props.children === 'Retry')!;
  await act(async () => retry.props.onPress());
  expect(query.refetch).toHaveBeenCalledTimes(1);
  connection.enabled = false;
  await act(async () => tree.update(<Library />));
  expect(text()).toContain('Connection settings');
});

test('continuation taps are serialized and refresh resets only this connection', async () => {
  query.hasNextPage = true;
  let finish!: () => void;
  query.fetchNextPage.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  await mount(<Library />);
  const load = tree.root
    .findAllByType('Button' as any)
    .find((item) => item.props.children === 'Load more playlists')!;
  let pending: Promise<void>;
  await act(async () => {
    pending = load.props.onPress();
    void load.props.onPress();
  });
  expect(query.fetchNextPage).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish();
    await pending;
  });
  await act(async () => tree.root.findByType('Action' as any).props.onPress());
  expect(reset).toHaveBeenCalledWith({
    queryKey: ['library', connection.scope, 'playlists'],
    exact: true,
  });
});

test('track list keeps duplicate videos, disables unavailable rows and plays exact global row', async () => {
  jest.useFakeTimers();
  query.data = {
    pages: [
      { items: [row, { ...row, index: 43, playable: false, videoId: null }] },
      { items: [{ ...row, index: 44 }] },
    ],
  };
  await mount(<Playlist />);
  const rows = tree.root.findAllByType('ListItem' as any);
  expect(rows).toHaveLength(3);
  expect(rows[1].props.disabled).toBe(true);
  expect(play).not.toHaveBeenCalled();
  await act(async () => rows[2].props.onPress());
  expect(play).toHaveBeenCalledWith(
    'PL_test',
    expect.objectContaining({ index: 44, videoId: 'abcdefghijk' }),
    expect.any(AbortSignal)
  );
  expect(text()).toContain('Request accepted');
  expect(text()).not.toContain('Playing Duplicate');
  playerGet.mockImplementation((path) =>
    Promise.resolve({
      status: 200,
      data:
        path === '/song'
          ? { videoId: row.videoId, playlistId: 'PL_test', isPaused: false }
          : { items: [] },
    })
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  expect(text()).toContain('Playing Duplicate on Pear Desktop');
});

test('accepted playback without observed matching state is reported as unconfirmed', async () => {
  jest.useFakeTimers();
  query.data = { pages: [{ items: [row] }] };
  playerGet.mockResolvedValue({
    status: 200,
    data: { videoId: row.videoId, playlistId: 'different', isPaused: false },
  });
  await mount(<Playlist />);
  await act(async () =>
    tree.root.findByType('ListItem' as any).props.onPress()
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(12000);
  });
  expect(text()).toContain('playback was not confirmed');
  expect(play).toHaveBeenCalledTimes(1);
});

test('queue reload errors do not hide confirmed song playback', async () => {
  jest.useFakeTimers();
  query.data = { pages: [{ items: [row] }] };
  playerGet.mockImplementation((path) =>
    path === '/queue'
      ? Promise.reject(new Error('Renderer loading'))
      : Promise.resolve({
          status: 200,
          data: {
            videoId: row.videoId,
            playlistId: 'PL_test',
            isPaused: false,
          },
        })
  );
  await mount(<Playlist />);
  await act(async () =>
    tree.root.findByType('ListItem' as any).props.onPress()
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  expect(text()).toContain('Playing Duplicate on Pear Desktop');
});

test('switching away cancels observation and never sends another play request', async () => {
  jest.useFakeTimers();
  query.data = { pages: [{ items: [row] }] };
  await mount(<Playlist />);
  await act(async () =>
    tree.root.findByType('ListItem' as any).props.onPress()
  );
  const signal = (
    play.mock.calls[0] as unknown as [string, LibraryTrack, AbortSignal]
  )[2];
  await act(async () => tree.unmount());
  expect(signal.aborted).toBe(true);
  expect(play).toHaveBeenCalledTimes(1);
});
