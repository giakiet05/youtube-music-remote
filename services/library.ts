import { AxiosInstance, isAxiosError } from 'axios';

import {
  LibraryImage,
  LibraryPage,
  LibraryPlaylist,
  LibraryTrack,
  LibraryTrackPage,
} from '../schemas/librarySchema';

/** Checks an unknown JSON value before accessing its fields.
 * @param value Untrusted API value.
 * @returns Whether value is a non-null object.
 */
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Validates artwork fields without trusting arbitrary response shapes.
 * @param value Unknown artwork list.
 * @returns Whether the list matches the desktop contract.
 */
function images(value: unknown): value is LibraryImage[] {
  return (
    Array.isArray(value) &&
    value.every(
      (image) =>
        record(image) &&
        typeof image.url === 'string' &&
        (image.width === undefined || typeof image.width === 'number') &&
        (image.height === undefined || typeof image.height === 'number')
    )
  );
}

/** Validates common playlist/track display metadata.
 * @param value Unknown row.
 * @returns Whether title, subtitle and artwork are present.
 */
function metadata(value: unknown): value is Record<string, unknown> {
  return (
    record(value) &&
    typeof value.title === 'string' &&
    typeof value.subtitle === 'string' &&
    images(value.thumbnails)
  );
}

/** Validates the page envelope, rejecting incompatible/older desktop responses.
 * @param value Unknown response body.
 * @returns Typed envelope; throws for malformed pages.
 */
function page(value: unknown): LibraryPage<unknown> {
  if (
    !record(value) ||
    !Array.isArray(value.items) ||
    !(
      value.nextCursor === null ||
      (typeof value.nextCursor === 'string' && value.nextCursor.length > 0)
    )
  ) {
    throw new Error('Unsupported playlist API response');
  }
  return value as LibraryPage<unknown>;
}

/** Parses playlist metadata without coercing missing server fields.
 * @param value Unknown response body.
 * @returns Validated page; throws for an incompatible schema.
 */
export function parsePlaylists(value: unknown): LibraryPage<LibraryPlaylist> {
  const result = page(value);
  if (
    !result.items.every(
      (item) =>
        metadata(item) &&
        typeof item.id === 'string' &&
        /^[\w-]{1,256}$/.test(item.id)
    )
  ) {
    throw new Error('Unsupported playlist API response');
  }
  return result as LibraryPage<LibraryPlaylist>;
}

/** Parses track rows while preserving unavailable positions and duplicates.
 * @param value Unknown response body.
 * @param id Requested playlist ID.
 * @returns Validated track page; throws on mismatched IDs or malformed rows.
 */
export function parseTracks(value: unknown, id: string): LibraryTrackPage {
  const result = page(value);
  if (
    !record(value) ||
    value.id !== id ||
    !result.items.every(
      (item) =>
        metadata(item) &&
        (item.videoId === null || typeof item.videoId === 'string') &&
        typeof item.duration === 'string' &&
        typeof item.playable === 'boolean' &&
        Number.isInteger(item.index) &&
        Number(item.index) >= 0 &&
        Number(item.index) <= 1000000 &&
        (!item.playable ||
          (typeof item.videoId === 'string' &&
            /^[\w-]{11}$/.test(item.videoId)))
    )
  )
    throw new Error('Unsupported playlist API response');
  return value as LibraryTrackPage;
}

/** Finds an unused continuation; stops servers that repeat an earlier cursor.
 * @param last Most recently received page.
 * @param used Cursors already fetched, including undefined for the first page.
 * @returns Next opaque cursor or undefined when exhausted/repeated.
 */
export function nextLibraryCursor(
  last: LibraryPage<unknown>,
  used: (string | undefined)[]
) {
  return last.nextCursor && !used.includes(last.nextCursor)
    ? last.nextCursor
    : undefined;
}

/** Builds the exact desktop selection, never deriving index from a rendered row.
 * @param track Selected server row.
 * @returns Play body; throws if the track cannot be played.
 */
export function playlistSelection(track: LibraryTrack) {
  if (
    !track.playable ||
    !track.videoId ||
    !/^[\w-]{11}$/.test(track.videoId) ||
    !Number.isInteger(track.index) ||
    track.index < 0 ||
    track.index > 1000000
  ) {
    throw new Error('This song is unavailable');
  }
  return { videoId: track.videoId, index: track.index };
}

/** Creates library operations bound to a captured player connection.
 * @param client Scoped player HTTP client.
 * @returns Browse/play operations; HTTP or validation failures reject.
 */
export function createLibraryService(client: AxiosInstance) {
  return {
    /** Reads account playlists without navigating the desktop player.
     * @param cursor Opaque continuation from this connection's previous page.
     * @param signal Optional cancellation for a departed screen.
     * @returns Validated page; rejects HTTP or schema failures.
     */
    async playlists(cursor?: string, signal?: AbortSignal) {
      const { data } = await client.get('/library/playlists', {
        params: { cursor },
        signal,
      });
      return parsePlaylists(data);
    },
    /** Reads songs while retaining the server's global positions.
     * @param id Selected playlist identifier.
     * @param cursor Opaque continuation for this playlist.
     * @param signal Optional screen cancellation.
     * @returns Validated page; rejects HTTP or schema failures.
     */
    async tracks(id: string, cursor?: string, signal?: AbortSignal) {
      const { data } = await client.get(
        `/library/playlists/${encodeURIComponent(id)}`,
        { params: { cursor }, signal }
      );
      return parseTracks(data, id);
    },
    /** Submits selected-song playback with the complete playlist context.
     * @param id Selected playlist identifier.
     * @param track Original server row, including its global index.
     * @param signal Optional cancellation before a request completes.
     * @returns Nothing after acceptance; rejects invalid rows or failed requests.
     */
    async play(id: string, track: LibraryTrack, signal?: AbortSignal) {
      const { status, data } = await client.post(
        `/library/playlists/${encodeURIComponent(id)}/play`,
        playlistSelection(track),
        { signal }
      );
      if (status !== 202 || data?.status !== 'accepted')
        throw new Error('Unexpected playlist playback response');
    },
  };
}

/** Maps failures to safe user-facing text without exposing response bodies/tokens.
 * @param error Request or schema failure.
 * @returns Actionable explanation, including old-server and expired-cursor cases.
 */
export function libraryErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const code = error.response?.data?.error;
    if (code === 'INVALID_CURSOR')
      return 'This browsing session expired. Refresh to start again.';
    if (code === 'SIGN_IN_REQUIRED')
      return 'Sign in to YouTube Music in Pear Desktop, then retry.';
    if (code === 'NOT_FOUND')
      return 'This playlist is no longer available. Refresh your library.';
    if (error.response?.status === 404 || error.response?.status === 405)
      return 'Playlist browsing requires the enhanced Pear Desktop playlist API.';
    if (error.response?.status === 401 || error.response?.status === 403)
      return 'Allow this remote in Pear Desktop, then retry.';
    if (code === 'PLAYER_UNAVAILABLE')
      return 'Wait for YouTube Music to finish loading in Pear Desktop, then retry.';
    return 'Could not reach the playlist API. Check your player connection and retry.';
  }
  return 'The player returned an incompatible playlist response. Use the enhanced Pear Desktop playlist API.';
}
