import { expect, test } from '@jest/globals';
import axios from 'axios';

import { LibraryTrack } from '../schemas/librarySchema';
import {
  createLibraryService,
  libraryErrorMessage,
  nextLibraryCursor,
  parsePlaylists,
  parseTracks,
  playlistSelection,
} from '../services/library';

const track: LibraryTrack = {
  videoId: 'abcdefghijk',
  title: 'Song',
  subtitle: 'Artist',
  duration: '3:00',
  index: 42,
  playable: true,
  thumbnails: [],
};

test('preserves duplicates, unavailable positions and global indices across pages', () => {
  const result = parseTracks(
    {
      id: 'PL_test',
      items: [
        track,
        { ...track, index: 43, videoId: null, playable: false },
        { ...track, index: 44 },
      ],
      nextCursor: 'opaque',
    },
    'PL_test'
  );
  expect(result.items.map((row) => row.index)).toEqual([42, 43, 44]);
  expect(result.items[2].videoId).toBe(result.items[0].videoId);
  expect(playlistSelection(result.items[2])).toEqual({
    videoId: 'abcdefghijk',
    index: 44,
  });
  expect(() => playlistSelection(result.items[1])).toThrow('unavailable');
});

test.each([
  {},
  { items: [], nextCursor: 3 },
  { items: [], nextCursor: '' },
  {
    items: [{ id: '../bad', title: 'x', subtitle: '', thumbnails: [] }],
    nextCursor: null,
  },
])('rejects incompatible playlist schema %j', (value) => {
  expect(() => parsePlaylists(value)).toThrow('Unsupported');
});

test.each([
  { ...track, index: -1 },
  { ...track, index: 0.5 },
  { ...track, index: 1000001 },
  { ...track, videoId: null },
  { ...track, thumbnails: {} },
  { ...track, playable: 'true' },
])('rejects malformed track row %j', (row) => {
  expect(() =>
    parseTracks({ id: 'PL_test', items: [row], nextCursor: null }, 'PL_test')
  ).toThrow('Unsupported');
});

test('accepts empty pages and rejects a response from another playlist', () => {
  expect(parsePlaylists({ items: [], nextCursor: null }).items).toEqual([]);
  expect(
    parseTracks({ id: 'PL_test', items: [], nextCursor: null }, 'PL_test').items
  ).toEqual([]);
  expect(() =>
    parseTracks({ id: 'other', items: [], nextCursor: null }, 'PL_test')
  ).toThrow();
});

test('stops repeated cursors and preserves opaque cursors unchanged', () => {
  expect(
    nextLibraryCursor({ items: [], nextCursor: 'opaque?=+/' }, [undefined])
  ).toBe('opaque?=+/');
  expect(
    nextLibraryCursor({ items: [], nextCursor: 'seen' }, [undefined, 'seen'])
  ).toBeUndefined();
  expect(
    nextLibraryCursor({ items: [], nextCursor: null }, [undefined])
  ).toBeUndefined();
});

test('browsing sends only GETs, passes cursors and selected playback retains context', async () => {
  const requests: {
    method?: string;
    url?: string;
    body?: unknown;
    cursor?: string;
  }[] = [];
  const client = axios.create({
    adapter: async (config) => {
      requests.push({
        method: config.method,
        url: config.url,
        body: config.data ? JSON.parse(config.data) : undefined,
        cursor: config.params?.cursor,
      });
      const data =
        config.method === 'post'
          ? { status: 'accepted' }
          : config.url?.endsWith('PL_test')
            ? { id: 'PL_test', items: [track], nextCursor: null }
            : { items: [], nextCursor: 'opaque' };
      return {
        config,
        status: config.method === 'post' ? 202 : 200,
        statusText: 'OK',
        headers: {},
        data,
      };
    },
  });
  const service = createLibraryService(client);
  await service.playlists();
  await service.tracks('PL_test', 'opaque');
  expect(requests.map((r) => r.method)).toEqual(['get', 'get']);
  expect(requests[1].cursor).toBe('opaque');
  await service.play('PL_test', track);
  expect(requests[2]).toMatchObject({
    method: 'post',
    url: '/library/playlists/PL_test/play',
    body: { videoId: 'abcdefghijk', index: 42 },
  });
});

test('does not mistake a successful but incompatible play response for acceptance', async () => {
  const client = axios.create({
    adapter: async (config) => ({
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { status: 'accepted' },
    }),
  });
  await expect(
    createLibraryService(client).play('PL_test', track)
  ).rejects.toThrow('Unexpected');
});

test.each([
  [404, undefined, 'enhanced Pear'],
  [401, undefined, 'Allow this remote'],
  [403, undefined, 'Allow this remote'],
  [400, 'INVALID_CURSOR', 'expired'],
  [409, 'SIGN_IN_REQUIRED', 'Sign in'],
  [404, 'NOT_FOUND', 'no longer'],
  [503, 'PLAYER_UNAVAILABLE', 'finish loading'],
])(
  'maps %s/%s to actionable text without leaking server data',
  (status, code, expected) => {
    const error = {
      isAxiosError: true,
      response: { status, data: { error: code, token: 'secret' } },
    };
    const message = libraryErrorMessage(error);
    expect(message).toContain(expected);
    expect(message).not.toContain('secret');
  }
);
