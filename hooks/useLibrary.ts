import { useMemo } from 'react';

import { useInfiniteQuery } from '@tanstack/react-query';

import { api, useSettingAtom } from '@/configs';
import { DEFAULT_SETTINGS } from '@/constants/defaultSettings';
import { createLibraryService, nextLibraryCursor } from '@/services/library';

/** Captures a player/profile for both cache isolation and in-flight requests.
 * @returns Connection-specific service, key and configured state.
 */
export function useLibraryConnection() {
  const [ip] = useSettingAtom('ipAddress');
  const [port] = useSettingAtom('port');
  const [profile] = useSettingAtom('connectionProfile');
  const host = `http://${ip || '0.0.0.0'}:${port || DEFAULT_SETTINGS.port}`;
  const service = useMemo(
    () => createLibraryService(api({ host, profile })),
    [host, profile]
  );
  return { service, scope: JSON.stringify([host, profile]), enabled: !!ip };
}

/** Fetches paged metadata for one captured connection without playback effects.
 * @param connection Current library connection.
 * @returns Infinite query with opaque, non-repeating cursors.
 */
export function useLibraryPlaylists(
  connection: ReturnType<typeof useLibraryConnection>
) {
  return useInfiniteQuery({
    queryKey: ['library', connection.scope, 'playlists'],
    queryFn: ({ pageParam, signal }) =>
      connection.service.playlists(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last, _pages, _param, params) =>
      nextLibraryCursor(last, params),
    enabled: connection.enabled,
    retry: false,
    staleTime: 60000,
  });
}

/** Fetches playlist tracks preserving each server-provided global index.
 * @param connection Current player/profile.
 * @param id Playlist identifier.
 * @returns Infinite track query; no play requests are issued.
 */
export function useLibraryTracks(
  connection: ReturnType<typeof useLibraryConnection>,
  id: string
) {
  return useInfiniteQuery({
    queryKey: ['library', connection.scope, 'tracks', id],
    queryFn: ({ pageParam, signal }) =>
      connection.service.tracks(id, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last, _pages, _param, params) =>
      nextLibraryCursor(last, params),
    enabled: connection.enabled && !!id,
    retry: false,
    staleTime: 60000,
  });
}
