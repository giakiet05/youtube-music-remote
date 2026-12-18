import { expect, test } from '@jest/globals';

import { mediaConnection, parseMediaStatus } from '../native/mediaControlState';

test('media connection captures the selected player/profile without credentials', () => {
  expect(mediaConnection('player.example', '26539', 2)).toEqual({
    origin: 'http://player.example:26539',
    device: 'Player 3 · player.example',
    key: '["http://player.example:26539",2]',
  });
  expect(mediaConnection('', '26539', 0)).toBeNull();
  expect(mediaConnection('player.example', '26539', 0)?.key).not.toBe(
    mediaConnection('player.example', '26539', 1)?.key
  );
});

test.each([
  ['user:secret@player', '26539', 0],
  ['http://player', '26539', 0],
  ['player', '0', 0],
  ['player', '65536', 0],
  ['player', 'not-a-port', 0],
  ['player', '80', -1],
])(
  'rejects invalid or credential-bearing player configuration',
  (host, port, profile) => {
    expect(() =>
      mediaConnection(String(host), String(port), Number(profile))
    ).toThrow();
  }
);

test('native status is allowlisted and strips arbitrary fields', () => {
  expect(
    parseMediaStatus({
      running: true,
      state: 'connected',
      device: 'Player 1',
      accessToken: 'fixture-only',
    })
  ).toEqual({
    running: true,
    state: 'connected',
    device: 'Player 1',
    message: undefined,
    userStopped: undefined,
  });
  expect(
    parseMediaStatus({ running: false, state: 'disabled', userStopped: true })
      .userStopped
  ).toBe(true);
});

test.each([
  null,
  {},
  { running: 'yes', state: 'connected' },
  { running: true, state: 'unknown' },
])('rejects an incompatible native status', (value) => {
  expect(() => parseMediaStatus(value)).toThrow('Invalid media service status');
});
