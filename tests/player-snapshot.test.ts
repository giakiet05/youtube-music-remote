import { expect, test } from '@jest/globals';

import { parsePlayerSnapshot } from '../schemas/playerSnapshot';
const state = {
  isPlaying: true,
  position: 0,
  volume: 45,
  muted: false,
  sampledAt: 123,
  song: {
    videoId: 'song',
    title: 'Track',
    playlistId: 'playlist',
    isPaused: true,
  },
};
test('root player state is authoritative and preserves zero seconds', () => {
  expect(parsePlayerSnapshot(state)).toEqual({
    ...state,
    song: { videoId: 'song', title: 'Track', playlistId: 'playlist' },
  });
  expect(
    parsePlayerSnapshot({ ...state, song: undefined, isPlaying: false }).song
  ).toBeUndefined();
});
test.each([
  { position: -1 },
  { volume: 101 },
  { volume: NaN },
  { sampledAt: undefined },
  { song: null },
  { song: undefined },
  { isPlaying: 'true' },
  { muted: 0 },
  { song: { title: 'Missing ID' } },
])('rejects malformed player observations %j', (change) => {
  expect(() => parsePlayerSnapshot({ ...state, ...change })).toThrow(
    'Incompatible player snapshot'
  );
});
