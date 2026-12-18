import { useEffect, useRef, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import {
  BrowseMutation,
  ContentItem,
  PlaybackSelection,
} from '@/schemas/browseSchema';
import { parsePlayerSnapshot } from '@/schemas/playerSnapshot';
import { browseErrorMessage } from '@/services/browse';

import { useBrowseConnection } from './useBrowse';

/** Provides captured-connection actions and honest acknowledgement/observation feedback.
 * @param connection Selected browsing connection.
 * @returns Action methods, pending state and a safe user-facing notice.
 */
export function useBrowseActions(
  connection: ReturnType<typeof useBrowseConnection>
) {
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const admitted = useRef(false);
  const mounted = useRef(true);
  const playback = useRef<AbortController | null>(null);
  const queries = useQueryClient();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      playback.current?.abort();
    };
  }, []);

  /** Serializes one explicit request and resets only this account's metadata after writes.
   * @param operation Captured request, never a mutable active-player accessor.
   * @param success Text for a genuinely verified mutation or acknowledged read-independent operation.
   * @param invalidate Whether a write requires fresh first pages.
   * @returns Result, or undefined after safe error reporting.
   */
  const run = async <T>(
    operation: () => Promise<T>,
    success: string,
    invalidate = false
  ): Promise<T | undefined> => {
    if (admitted.current) return;
    admitted.current = true;
    setBusy(true);
    try {
      const result = await operation();
      if (mounted.current) {
        const mutation = result as BrowseMutation | undefined;
        setNotice(
          mutation && typeof mutation.verified === 'boolean'
            ? mutation.verified && mutation.status === 'confirmed'
              ? success
              : 'Request submitted. Refresh to verify the change.'
            : success
        );
      }
      if (invalidate)
        await queries.resetQueries({ queryKey: ['library', connection.scope] });
      return result;
    } catch (error) {
      if (mounted.current) setNotice(browseErrorMessage(error));
    } finally {
      admitted.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  /** Observes song and queue independently after a contextual playback submission.
   * @param selection Accepted server-context selection.
   * @param signal Cancellation for another request, profile or screen.
   * @param expectedPlaylist Optional resolved album playlist supplied by the detail response.
   * @returns Promise that reports confirmation only for a matching active state.
   */
  const observe = async (
    selection: PlaybackSelection,
    signal: AbortSignal,
    expectedPlaylist?: string
  ) => {
    if (!selection.videoId && !selection.playlistId && !expectedPlaylist)
      return;
    for (let attempt = 0; attempt < 12 && !signal.aborted; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const [songResult, queueResult] = await Promise.allSettled([
        connection.client.get<unknown>('/player', {
          signal,
          timeout: 3000,
        }),
        connection.client.get('/queue', { signal, timeout: 3000 }),
      ]);
      if (signal.aborted || !mounted.current) return;
      const song =
        songResult.status === 'fulfilled' && songResult.value.status === 200
          ? parsePlayerSnapshot(songResult.value.data)
          : null;
      if (song) void queries.invalidateQueries({ queryKey: ['nowPlaying'] });
      if (
        queueResult.status === 'fulfilled' &&
        queueResult.value.status === 200
      )
        queries.setQueryData(['queue'], queueResult.value.data);
      const playlist = selection.playlistId || expectedPlaylist;
      if (
        song &&
        song.isPlaying &&
        !!song.song &&
        (!selection.videoId || song.song.videoId === selection.videoId) &&
        (!playlist || song.song.playlistId === playlist)
      ) {
        setNotice(`Playing ${song.song.title} on the selected player.`);
        return;
      }
    }
    if (!signal.aborted && mounted.current)
      setNotice(
        'Request accepted, but playback was not confirmed. Check Pear Desktop or return to the player.'
      );
  };

  /** Sends play now exactly once; observation does not block unrelated metadata actions.
   * @param selection Exact contextual request.
   * @param expectedPlaylist Optional server-resolved album playlist for confirmation.
   * @returns Promise after submission, while observation continues until confirmed or cancelled.
   */
  const play = async (
    selection: PlaybackSelection,
    expectedPlaylist?: string
  ) => {
    if (admitted.current) return;
    playback.current?.abort();
    const controller = new AbortController();
    playback.current = controller;
    const accepted = await run(
      async () => {
        await connection.browse.play(selection, controller.signal);
        return true;
      },
      selection.videoId || selection.playlistId || expectedPlaylist
        ? 'Playback request accepted. Waiting for the selected player…'
        : 'Playback request accepted. Return to the player to see the result.'
    );
    if (accepted && !controller.signal.aborted && mounted.current)
      void observe(selection, controller.signal, expectedPlaylist).catch(() => {
        if (mounted.current && !controller.signal.aborted)
          setNotice(
            'Playback request accepted, but state could not be confirmed.'
          );
      });
  };

  /** Sends a single song insertion request without changing its source release.
   * @param item Available song.
   * @param mode Requested insertion position.
   * @returns Promise after request acknowledgement.
   */
  const queue = (item: ContentItem, mode: 'next' | 'queue') =>
    run(
      () => connection.browse.queue(item.videoId || '', mode),
      'Queue request sent.'
    );

  return {
    notice,
    busy,
    run,
    play,
    queue,
    report: (message: string) => {
      if (mounted.current) setNotice(message);
    },
  };
}
