import { expect, test } from '@jest/globals';
import axios from 'axios';

import { BrowseRequest, ContentItem } from '../schemas/browseSchema';
import {
  browseErrorMessage,
  browseRoute,
  createBrowseService,
  parseBrowseDocument,
  parseBrowseMutation,
  parseContentItem,
} from '../services/browse';
import {
  browsePlayback,
  browseRows,
  playableSong,
  playlistMove,
} from '../utils/browse';

const song: ContentItem = {
  kind: 'song',
  id: 'abcdefghijk',
  videoId: 'abcdefghijk',
  title: 'Song',
  subtitle: 'Artist',
  thumbnails: [],
  artists: [],
  index: 42,
  playable: true,
  setVideoId: 'occurrence-a',
};
const album: ContentItem = {
  kind: 'album',
  id: 'MPRE_fixture',
  title: 'Album',
  subtitle: 'Artist',
  thumbnails: [],
  artists: [],
};

test('normalized pages retain duplicates, unavailable slots, indices and exact occurrence identities', () => {
  const items = [
    song,
    {
      ...song,
      id: '',
      videoId: null,
      playable: false,
      index: 43,
      setVideoId: 'occurrence-b',
    },
    { ...song, index: 44, setVideoId: 'occurrence-c' },
  ];
  const page = parseBrowseDocument({ items, nextCursor: 'opaque?=+/' });
  expect(page.items.map((item) => item.index)).toEqual([42, 43, 44]);
  expect(page.items.map((item) => item.setVideoId)).toEqual([
    'occurrence-a',
    'occurrence-b',
    'occurrence-c',
  ]);
  expect(playableSong(page.items[1])).toBe(false);
  expect(
    browsePlayback(page.items[2], { kind: 'album', id: album.id })
  ).toEqual({ videoId: song.videoId, albumId: album.id, index: 44 });
  expect(
    browsePlayback(page.items[2], { kind: 'playlist', id: 'PL_fixture' })
  ).toEqual({ videoId: song.videoId, playlistId: 'PL_fixture', index: 44 });
});

test.each([
  { ...song, artists: null },
  { ...song, kind: 'unknown' },
  { ...song, index: -1 },
  { ...song, index: 0.5 },
  { ...song, durationSeconds: Infinity },
  { ...song, editable: 'yes' },
  { ...song, thumbnails: [{ url: 4 }] },
])('rejects malformed normalized content rows', (value) => {
  expect(() => parseContentItem(value)).toThrow('Incompatible');
});

test('rejects mismatched details and malformed pages without guessing IDs', () => {
  expect(() =>
    parseBrowseDocument(
      { id: 'other', kind: 'album', items: [], nextCursor: null },
      { id: album.id, kind: 'album' }
    )
  ).toThrow('Mismatched');
  expect(() => parseBrowseDocument({ items: [], nextCursor: 1 })).toThrow(
    'Incompatible'
  );
  expect(() =>
    parseBrowseDocument({
      items: [],
      nextCursor: null,
      sections: [{ title: 3, items: [] }],
    })
  ).toThrow('Incompatible');
  expect(() =>
    browsePlayback(
      { ...song, index: undefined },
      { kind: 'album', id: album.id }
    )
  ).toThrow('Refresh');
  expect(() => browsePlayback({ ...song, playable: false })).toThrow(
    'unavailable'
  );
});

test('grouped home/history rows preserve repeated cards without repeating flat representations', () => {
  const rows = browseRows([
    {
      items: [album],
      nextCursor: 'next',
      sections: [
        { title: 'Mixes', items: [album] },
        { title: 'Again', items: [album] },
      ],
    },
    { items: [song], nextCursor: null },
  ]);
  expect(rows.filter((row) => row.item)).toHaveLength(3);
  expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length);
  expect(rows.filter((row) => row.heading).map((row) => row.heading)).toEqual([
    'Mixes',
    'Again',
  ]);
});

test('play-all, shuffle and selected tracks use contextual playback bodies', () => {
  expect(browsePlayback(album)).toEqual({ albumId: album.id, shuffle: false });
  expect(browsePlayback(album, undefined, true)).toEqual({
    albumId: album.id,
    shuffle: true,
  });
  expect(
    browsePlayback({ ...album, kind: 'playlist', id: 'PL_fixture' })
  ).toEqual({ playlistId: 'PL_fixture', shuffle: false });
  expect(browsePlayback(song)).toEqual({ videoId: song.videoId });
});

test('reordering targets duplicate occurrences and never manufactures a missing predecessor', () => {
  const items = [
    song,
    { ...song, index: 43, setVideoId: 'occurrence-b' },
    { ...song, index: 44, setVideoId: 'occurrence-c' },
  ];
  expect(playlistMove(items, items[1], 'up')).toEqual({
    setVideoId: 'occurrence-b',
    afterSetVideoId: null,
  });
  expect(playlistMove(items, items[0], 'down')).toEqual({
    setVideoId: 'occurrence-a',
    afterSetVideoId: 'occurrence-b',
  });
  expect(playlistMove(items, items[2], 'up')).toEqual({
    setVideoId: 'occurrence-c',
    afterSetVideoId: 'occurrence-a',
  });
  expect(() => playlistMove(items, items[0], 'up')).toThrow();
  expect(() => playlistMove(items, items[2], 'down')).toThrow();
  expect(() =>
    playlistMove(
      [{ ...song, setVideoId: undefined }, items[1], items[2]],
      items[2],
      'up'
    )
  ).toThrow('Refresh');
});

test.each([
  ['playlists', '/library/playlists'],
  ['albums', '/library/albums'],
  ['artists', '/library/artists'],
  ['liked-songs', '/library/liked-songs'],
  ['home', '/home'],
  ['history', '/history'],
] as [BrowseRequest['resource'], string][])(
  'maps the documented %s route without playback',
  (resource, path) => {
    expect(browseRoute({ resource }, 'cursor')).toEqual({
      path,
      params: { cursor: 'cursor' },
    });
  }
);

test('search and release cursors retain their exact filters and encoded identities', () => {
  expect(
    browseRoute({ resource: 'search', q: ' Miku ', type: 'albums' }, 'opaque')
  ).toEqual({
    path: '/search',
    params: { cursor: 'opaque', q: 'Miku', type: 'albums' },
  });
  expect(
    browseRoute(
      { resource: 'artist-releases', id: 'UC_fixture', type: 'singles' },
      'opaque'
    )
  ).toEqual({
    path: '/artists/UC_fixture/releases',
    params: { cursor: 'opaque', type: 'singles' },
  });
  expect(browseRoute({ resource: 'album', id: 'id/with space' }).path).toBe(
    '/albums/id%2Fwith%20space'
  );
  expect(() => browseRoute({ resource: 'search', q: '' })).toThrow();
});

test('write responses retain submitted versus readback-verified confirmation', () => {
  expect(parseBrowseMutation({ status: 'submitted', verified: false })).toEqual(
    { status: 'submitted', verified: false }
  );
  expect(parseBrowseMutation({ status: 'confirmed', verified: true })).toEqual({
    status: 'confirmed',
    verified: true,
  });
  expect(() =>
    parseBrowseMutation({ status: 'accepted', verified: true })
  ).toThrow();
  expect(() => parseBrowseMutation({ status: 'confirmed' })).toThrow();
});

test('service sends all management operations with exact IDs, bodies and occurrence keys', async () => {
  const calls: { method?: string; url?: string; body: unknown }[] = [];
  const client = axios.create({
    adapter: async (config) => {
      calls.push({
        method: config.method,
        url: config.url,
        body: config.data ? JSON.parse(config.data) : undefined,
      });
      const creation =
        config.method === 'post' && config.url === '/library/playlists';
      const playback = config.url === '/playback';
      return {
        config,
        headers: {},
        status: playback ? 202 : creation ? 201 : 200,
        statusText: 'OK',
        data: playback
          ? { status: 'accepted' }
          : creation
            ? {
                status: 'confirmed',
                verified: true,
                resource: {
                  id: 'PL_private_fixture',
                  kind: 'playlist',
                  title: 'Private fixture',
                  items: [],
                  nextCursor: null,
                },
              }
            : { status: 'confirmed', verified: true },
      };
    },
  });
  const service = createBrowseService(client);
  await service.createPlaylist(' Private fixture ');
  await service.renamePlaylist('PL_private_fixture', ' Renamed ');
  await service.addTracks('PL_private_fixture', [song.videoId!, song.videoId!]);
  await service.removeTrack('PL_private_fixture', {
    videoId: song.videoId!,
    setVideoId: 'occurrence-b',
  });
  await service.moveTrack('PL_private_fixture', {
    setVideoId: 'occurrence-c',
    afterSetVideoId: null,
  });
  await service.savePlaylist('PL_private_fixture', true);
  await service.saveAlbum(album.id, false);
  await service.followArtist('UC_fixture', true);
  await service.queue(song.videoId!, 'next');
  await service.play(browsePlayback(song, { kind: 'album', id: album.id }));
  expect(calls).toEqual([
    {
      method: 'post',
      url: '/library/playlists',
      body: { title: 'Private fixture', privacy: 'PRIVATE' },
    },
    {
      method: 'patch',
      url: '/library/playlists/PL_private_fixture',
      body: { title: 'Renamed' },
    },
    {
      method: 'post',
      url: '/library/playlists/PL_private_fixture/tracks',
      body: { videoIds: [song.videoId, song.videoId] },
    },
    {
      method: 'delete',
      url: '/library/playlists/PL_private_fixture/tracks',
      body: { items: [{ videoId: song.videoId, setVideoId: 'occurrence-b' }] },
    },
    {
      method: 'patch',
      url: '/library/playlists/PL_private_fixture/tracks/order',
      body: { setVideoId: 'occurrence-c', afterSetVideoId: null },
    },
    {
      method: 'put',
      url: '/library/playlists/PL_private_fixture/saved',
      body: { saved: true },
    },
    { method: 'put', url: `/albums/${album.id}/saved`, body: { saved: false } },
    {
      method: 'put',
      url: '/artists/UC_fixture/followed',
      body: { followed: true },
    },
    {
      method: 'post',
      url: '/queue/actions',
      body: { videoId: song.videoId, mode: 'next' },
    },
    {
      method: 'post',
      url: '/playback',
      body: { videoId: song.videoId, albumId: album.id, index: 42 },
    },
  ]);
});

test('legacy playlist pages are adapted without losing unavailable positions or enriched occurrence fields', async () => {
  const client = axios.create({
    adapter: async (config) => ({
      config,
      headers: {},
      status: 200,
      statusText: 'OK',
      data:
        config.url === '/library/playlists'
          ? {
              items: [
                {
                  id: 'PL_fixture',
                  title: 'Playlist',
                  subtitle: '',
                  thumbnails: [],
                  editable: true,
                },
              ],
              nextCursor: null,
            }
          : {
              id: 'PL_fixture',
              items: [
                { ...song, kind: undefined, id: undefined },
                {
                  ...song,
                  kind: undefined,
                  id: undefined,
                  index: 43,
                  videoId: null,
                  playable: false,
                  setVideoId: 'unavailable-occurrence',
                },
              ],
              nextCursor: null,
              editable: true,
            },
    }),
  });
  const service = createBrowseService(client);
  expect(
    (await service.page({ resource: 'playlists' })).items[0]
  ).toMatchObject({ kind: 'playlist', editable: true });
  const detail = await service.page({ resource: 'playlist', id: 'PL_fixture' });
  expect(detail.items[1]).toMatchObject({
    index: 43,
    videoId: null,
    playable: false,
    setVideoId: 'unavailable-occurrence',
  });
  expect(detail.editable).toBe(true);
});

test.each([
  [404, undefined, 'enhanced Pear'],
  [401, undefined, 'Approve'],
  [403, undefined, 'cannot be edited'],
  [409, undefined, 'playlist changed'],
  [400, 'INVALID_CURSOR', 'expired'],
  [409, 'SIGN_IN_REQUIRED', 'Sign in'],
])(
  'maps browsing failures without displaying response secrets',
  (status, code, expected) => {
    const message = browseErrorMessage({
      isAxiosError: true,
      response: {
        status,
        data: { error: code, privateData: 'fixture-private-value' },
      },
    });
    expect(message).toContain(expected);
    expect(message).not.toContain('fixture-private-value');
  }
);

test('album/playlist track views exclude unrelated recommendation songs from contextual positions', () => {
  const recommended = { ...song, index: 0, videoId: 'other_video' };
  const pages = [
    {
      items: [song],
      nextCursor: null,
      sections: [{ title: 'Recommendations', items: [recommended] }],
    },
  ];
  expect(browseRows(pages, true)).toEqual([
    { key: `0:item:${song.setVideoId || 0}`, item: song },
  ]);
  expect(
    browseRows(pages).some((row) => row.item?.videoId === recommended.videoId)
  ).toBe(true);
});
