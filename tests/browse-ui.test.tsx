import { Fragment, act, createElement } from 'react';

import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { ReactTestRenderer, create } from 'react-test-renderer';

import type {
  BrowseDocument,
  BrowseRequest,
  ContentItem,
} from '../schemas/browseSchema';
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const push = jest.fn();
const reset = jest.fn();
const play = jest.fn();
const queue = jest.fn();
const report = jest.fn();
const mutation = jest
  .fn<(...args: unknown[]) => Promise<unknown>>()
  .mockResolvedValue({ status: 'confirmed', verified: true });
const connection = {
  scope: '["http://player",0]',
  enabled: true,
  browse: {
    createPlaylist: mutation,
    renamePlaylist: mutation,
    moveTrack: mutation,
    removeTrack: mutation,
    addTracks: mutation,
    saveAlbum: mutation,
    savePlaylist: mutation,
    followArtist: mutation,
  },
};
const query = {
  data: undefined as { pages: BrowseDocument[] } | undefined,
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
jest.mock('expo-router', () => ({ router: { push } }));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ resetQueries: reset }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}));
jest.mock('../components', () => ({ TextDialog: 'TextDialog' }));
jest.mock('../hooks/useNowPlaying', () => ({
  useNowPlaying: () => ({
    data: { videoId: 'abcdefghijk', title: 'Current', artist: 'Artist' },
  }),
}));
jest.mock('../hooks/useBrowse', () => ({
  useBrowseDocument: () => query,
  browseQueryKey: (scope: string, request: unknown) => [
    'library',
    scope,
    request,
  ],
}));
jest.mock('../hooks/useBrowseActions', () => ({
  useBrowseActions: () => ({
    play,
    queue,
    report,
    busy: false,
    notice: '',
    run: async (operation: () => Promise<unknown>) => operation(),
  }),
}));
jest.mock('react-native', () => ({
  View: 'View',
  Image: 'Image',
  FlatList: ({
    data,
    renderItem,
    ListHeaderComponent,
    ListEmptyComponent,
    ListFooterComponent,
    ...props
  }: any) =>
    createElement(
      'FlatList',
      props,
      ListHeaderComponent,
      data.length
        ? data.map((item: any, index: number) =>
            createElement(Fragment, { key: index }, renderItem({ item }))
          )
        : ListEmptyComponent,
      ListFooterComponent
    ),
}));
jest.mock('react-native-paper', () => ({
  Text: 'Text',
  Button: 'Button',
  ActivityIndicator: 'ActivityIndicator',
  Portal: 'Portal',
  IconButton: 'IconButton',
  Dialog: Object.assign(
    ({ children }: any) => createElement('Dialog', null, children),
    {
      Title: 'DialogTitle',
      Content: 'DialogContent',
      Actions: 'DialogActions',
      ScrollArea: 'DialogScrollArea',
    }
  ),
  List: {
    Subheader: 'Subheader',
    Icon: 'ListIcon',
    Item: ({ left, right, ...props }: any) =>
      createElement('ListItem', props, left?.(), right?.()),
  },
  Menu: Object.assign(
    ({ visible, anchor, children }: any) =>
      createElement('Menu', null, anchor, visible ? children : null),
    { Item: 'MenuItem' }
  ),
  useTheme: () => ({ colors: { secondaryContainer: '#eee' } }),
}));
const { ContentBrowser } = jest.requireActual<
  typeof import('../components/Browse/ContentBrowser')
>('../components/Browse/ContentBrowser');
let tree: ReactTestRenderer;
const row: ContentItem = {
  kind: 'song',
  id: 'abcdefghijk',
  videoId: 'abcdefghijk',
  title: 'Song',
  subtitle: 'Artist',
  artists: [],
  thumbnails: [],
  index: 40,
  setVideoId: 'occurrence-a',
  playable: true,
};
/** Mounts the real shared browser with query/transport boundaries substituted. */
async function mount(
  request: BrowseRequest,
  document?: Partial<BrowseDocument>
) {
  query.data = document
    ? { pages: [{ items: [], nextCursor: null, ...document }] }
    : undefined;
  await act(async () => {
    tree = create(
      <ContentBrowser connection={connection as any} request={request} />
    );
  });
}
/** Returns a visible button by text. */
function button(label: string) {
  return tree.root
    .findAllByType('Button' as any)
    .find((x) => x.props.children === label)!;
}
/** Opens a row menu without submitting an action. */
async function menu(index = 0) {
  await act(async () =>
    tree.root.findAllByType('IconButton' as any)[index].props.onPress()
  );
}
/** Selects a visible row-menu action. */
async function select(title: string) {
  await act(async () =>
    tree.root
      .findAllByType('MenuItem' as any)
      .find((x) => x.props.title === title)!
      .props.onPress()
  );
}
beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(query, {
    data: undefined,
    isPending: false,
    isError: false,
    isFetching: false,
    isRefetching: false,
    isFetchNextPageError: false,
    hasNextPage: false,
    error: undefined,
  });
  connection.enabled = true;
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
});
test('album browsing does not play; exact global selection and play-all/shuffle preserve album context', async () => {
  await mount(
    { resource: 'album', id: 'MPRE_album' },
    {
      id: 'MPRE_album',
      kind: 'album',
      title: 'Album',
      playlistId: 'OLAK_context',
      items: [row, { ...row, index: 42, setVideoId: 'occurrence-b' }],
    }
  );
  expect(play).not.toHaveBeenCalled();
  expect(mutation).not.toHaveBeenCalled();
  await act(async () =>
    tree.root.findAllByType('ListItem' as any)[1].props.onPress()
  );
  expect(play).toHaveBeenLastCalledWith(
    { videoId: 'abcdefghijk', albumId: 'MPRE_album', index: 42 },
    'OLAK_context'
  );
  await act(async () => button('Play all').props.onPress());
  expect(play).toHaveBeenLastCalledWith(
    { albumId: 'MPRE_album', shuffle: false },
    'OLAK_context'
  );
  await act(async () => button('Shuffle').props.onPress());
  expect(play).toHaveBeenLastCalledWith(
    { albumId: 'MPRE_album', shuffle: true },
    'OLAK_context'
  );
});
test('unavailable positions remain visible and refuse playback or queue actions', async () => {
  await mount(
    { resource: 'playlist', id: 'PL_test' },
    { items: [{ ...row, videoId: null, playable: false }] }
  );
  const item = tree.root.findByType('ListItem' as any);
  expect(item.props.title).toBe('41. Song');
  expect(item.props.accessibilityState.disabled).toBe(true);
  await act(async () => item.props.onPress());
  expect(play).not.toHaveBeenCalled();
  await menu();
  expect(
    tree.root
      .findAllByType('MenuItem' as any)
      .find((x) => x.props.title === 'Play next')!.props.disabled
  ).toBe(true);
});
test('artist releases navigate separately; follow is an explicit request', async () => {
  await mount(
    { resource: 'artist', id: 'UC_artist' },
    { id: 'UC_artist', kind: 'artist', title: 'Artist', followed: false }
  );
  await act(async () => button('Singles').props.onPress());
  expect(push).toHaveBeenCalledWith(
    expect.objectContaining({
      params: expect.objectContaining({ id: 'UC_artist', type: 'singles' }),
    })
  );
  expect(mutation).not.toHaveBeenCalled();
  await act(async () => button('Follow artist').props.onPress());
  expect(mutation).toHaveBeenCalledWith('UC_artist', true);
});
test('private creation and rename use explicit dialogs; read-only playlists omit editing', async () => {
  await mount({ resource: 'playlists' }, { items: [] });
  await act(async () => button('Create private playlist').props.onPress());
  await act(async () =>
    tree.root.findByType('TextDialog' as any).props.onSubmit('Private test')
  );
  expect(mutation).toHaveBeenCalledWith('Private test');
  await act(async () => tree.unmount());
  await mount(
    { resource: 'playlist', id: 'PL_test' },
    { editable: false, items: [row] }
  );
  expect(button('Rename playlist')).toBeUndefined();
  await menu();
  expect(
    tree.root
      .findAllByType('MenuItem' as any)
      .some((x) => x.props.title === 'Remove this occurrence')
  ).toBe(false);
});
test('duplicate occurrence removal requires confirmation and move uses exact predecessor', async () => {
  await mount(
    { resource: 'playlist', id: 'PL_test' },
    {
      editable: true,
      items: [
        row,
        { ...row, index: 41, setVideoId: 'occurrence-b' },
        { ...row, index: 42, setVideoId: 'occurrence-c' },
      ],
    }
  );
  await menu(1);
  await select('Move up');
  expect(mutation).toHaveBeenCalledWith('PL_test', {
    setVideoId: 'occurrence-b',
    afterSetVideoId: null,
  });
  mutation.mockClear();
  await menu(1);
  await select('Remove this occurrence');
  expect(mutation).not.toHaveBeenCalled();
  await act(async () => button('Remove occurrence').props.onPress());
  expect(mutation).toHaveBeenCalledWith('PL_test', {
    videoId: 'abcdefghijk',
    setVideoId: 'occurrence-b',
  });
});
test('common menu queue operations preserve selected video and add picker waits for selection', async () => {
  await mount({ resource: 'history' }, { items: [row] });
  await menu();
  await select('Play next');
  expect(queue).toHaveBeenCalledWith(row, 'next');
  await menu();
  await select('Add to queue');
  expect(queue).toHaveBeenCalledWith(row, 'queue');
  await menu();
  await select('Add to playlist');
  expect(mutation).not.toHaveBeenCalled();
  expect(JSON.stringify(tree.toJSON())).toContain('Add to playlist');
});
test('loading, empty, unsupported, retry, continuation and refresh use actual query state', async () => {
  query.isPending = true;
  await mount({ resource: 'home' });
  expect(JSON.stringify(tree.toJSON())).toContain('Loading music');
  query.isPending = false;
  query.isError = true;
  query.error = { isAxiosError: true, response: { status: 404 } };
  await act(async () =>
    tree.update(
      <ContentBrowser
        connection={connection as any}
        request={{ resource: 'home' }}
      />
    )
  );
  expect(JSON.stringify(tree.toJSON())).toContain('enhanced Pear browsing API');
  await act(async () => button('Retry').props.onPress());
  expect(query.refetch).toHaveBeenCalled();
  query.isError = false;
  query.hasNextPage = true;
  await act(async () =>
    tree.update(
      <ContentBrowser
        connection={connection as any}
        request={{ resource: 'home' }}
      />
    )
  );
  await act(async () => button('Load more').props.onPress());
  expect(query.fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
  await act(async () => button('Refresh from start').props.onPress());
  expect(reset).toHaveBeenCalledWith({
    queryKey: ['library', connection.scope, { resource: 'home' }],
    exact: true,
  });
});
