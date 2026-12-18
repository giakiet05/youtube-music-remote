import { act, useEffect } from 'react';

import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { ReactTestRenderer, create } from 'react-test-renderer';
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const reset = jest
  .fn<(...args: unknown[]) => Promise<void>>()
  .mockResolvedValue(undefined);
const set = jest.fn();
const invalidate = jest.fn();
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    resetQueries: reset,
    setQueryData: set,
    invalidateQueries: invalidate,
  }),
}));
jest.mock('../hooks/useBrowse', () => ({}));
const { useBrowseActions } = jest.requireActual<
  typeof import('../hooks/useBrowseActions')
>('../hooks/useBrowseActions');
const get =
  jest.fn<(path: string) => Promise<{ status: number; data: unknown }>>();
const play = jest
  .fn<(...args: unknown[]) => Promise<void>>()
  .mockResolvedValue(undefined);
const connection = {
  scope: '["http://player",1]',
  client: { get },
  browse: { play },
};
let actions: ReturnType<typeof useBrowseActions>;
let tree: ReactTestRenderer;
/** Exposes the real controller state through a minimal React lifecycle. */
function Probe() {
  const current = useBrowseActions(connection as any);
  useEffect(() => {
    actions = current;
  });
  return null;
}
beforeEach(async () => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  await act(async () => {
    tree = create(<Probe />);
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.useRealTimers();
});
test('writes serialize rapid taps and invalidate only captured account; submitted never says confirmed', async () => {
  let finish!: (value: unknown) => void;
  const operation = jest.fn(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  await act(async () => {
    void actions.run(operation, 'Playlist renamed.', true);
    void actions.run(operation, 'Playlist renamed.', true);
  });
  expect(operation).toHaveBeenCalledTimes(1);
  expect(actions.busy).toBe(true);
  await act(async () => finish({ status: 'submitted', verified: false }));
  expect(actions.notice).toContain('Refresh to verify');
  expect(actions.notice).not.toContain('renamed');
  expect(reset).toHaveBeenCalledWith({
    queryKey: ['library', connection.scope],
  });
  expect(actions.busy).toBe(false);
  await act(async () => {
    await actions.run(
      async () => ({ status: 'confirmed', verified: true }),
      'Playlist renamed.',
      true
    );
  });
  expect(actions.notice).toBe('Playlist renamed.');
});
test('accepted playback waits for matching root player state, even when song claims unpaused', async () => {
  const song = {
    videoId: 'abcdefghijk',
    playlistId: 'PL_context',
    title: 'Track',
    isPaused: false,
  };
  get.mockImplementation(async (path) => ({
    status: 200,
    data:
      path === '/player'
        ? {
            isPlaying: false,
            position: 0,
            volume: 45,
            muted: false,
            sampledAt: 123,
            song,
          }
        : { items: [] },
  }));
  await act(async () =>
    actions.play({
      videoId: song.videoId,
      playlistId: song.playlistId,
      index: 42,
    })
  );
  expect(actions.notice).toContain('accepted');
  expect(play).toHaveBeenCalledTimes(1);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  expect(actions.notice).not.toContain('Playing Track');
  get.mockImplementation(async (path) => ({
    status: 200,
    data:
      path === '/player'
        ? {
            isPlaying: true,
            position: 1,
            volume: 45,
            muted: false,
            sampledAt: 124,
            song,
          }
        : { items: [] },
  }));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  expect(actions.notice).toBe('Playing Track on the selected player.');
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['nowPlaying'] });
  expect(set).toHaveBeenCalledWith(['queue'], { items: [] });
});
test('queue read failure does not hide confirmed contextual playback; unmount cancels later observation', async () => {
  get.mockImplementation(async (path) => {
    if (path === '/queue') throw new Error('Unavailable');
    return {
      status: 200,
      data: {
        isPlaying: true,
        position: 0,
        volume: 45,
        muted: false,
        sampledAt: 0,
        song: {
          videoId: 'abcdefghijk',
          title: 'Track',
          playlistId: 'PL_context',
        },
      },
    };
  });
  await act(async () =>
    actions.play(
      { videoId: 'abcdefghijk', albumId: 'MPRE_album', index: 7 },
      'PL_context'
    )
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
  expect(actions.notice).toContain('Playing Track');
  await act(async () => actions.play({ videoId: 'abcdefghijk' }));
  const signal = play.mock.calls[1][1] as AbortSignal;
  await act(async () => tree.unmount());
  expect(signal.aborted).toBe(true);
  expect(play).toHaveBeenCalledTimes(2);
});
test('mismatched context times out honestly and network errors are safe', async () => {
  get.mockResolvedValue({
    status: 200,
    data: {
      isPlaying: true,
      position: 1,
      volume: 45,
      muted: false,
      sampledAt: 0,
      song: { videoId: 'abcdefghijk', title: 'Track', playlistId: 'other' },
    },
  });
  await act(async () =>
    actions.play({ videoId: 'abcdefghijk', playlistId: 'PL_context' })
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(12000);
  });
  expect(actions.notice).toContain('not confirmed');
  expect(play).toHaveBeenCalledTimes(1);
  await act(async () => {
    await actions.run(async () => {
      throw new Error('Private upstream payload');
    }, 'Saved');
  });
  expect(actions.notice).not.toContain('Private upstream payload');
});
