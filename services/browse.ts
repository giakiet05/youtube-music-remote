import { AxiosInstance, isAxiosError } from 'axios';

import {
  BrowseDocument,
  BrowseMutation,
  BrowseRequest,
  ContentArtist,
  ContentImage,
  ContentItem,
  ContentKind,
  PlaybackSelection,
} from '../schemas/browseSchema';

/** Safe local validation error; it contains no upstream payload or credentials. */
export class BrowseInputError extends Error {}

/** Validates the desktop's documented playlist-title constraints.
 * @param title User-entered title.
 * @returns Human-readable error, or null when valid.
 */
export function playlistTitleError(title: string): string | null {
  if (!title.trim()) return 'A playlist title is required';
  return title.trim().length > 150 || /[<>]/.test(title)
    ? 'Use 1–150 characters without < or >.'
    : null;
}

/** Recognizes a JSON object before reading allowlisted fields.
 * @param value Untrusted API data.
 * @returns Whether the value is a non-null object.
 */
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Checks one optional primitive without coercing absent or mistyped values.
 * @param value Unknown JSON field.
 * @param type Expected primitive type.
 * @returns Whether absent or a correctly typed finite value.
 */
function optional(
  value: unknown,
  type: 'string' | 'number' | 'boolean'
): boolean {
  return (
    value === undefined ||
    (typeof value === type && (type !== 'number' || Number.isFinite(value)))
  );
}

/** Validates artwork data supplied by Pear, without parsing a raw service response.
 * @param value Unknown thumbnail list.
 * @returns Whether the value matches the normalized contract.
 */
function images(value: unknown): value is ContentImage[] {
  return (
    Array.isArray(value) &&
    value.every(
      (image) =>
        object(image) &&
        typeof image.url === 'string' &&
        optional(image.width, 'number') &&
        optional(image.height, 'number')
    )
  );
}

/** Validates display/navigable artists, preserving entries with no browse ID.
 * @param value Unknown artist list.
 * @returns Whether every artist has a display name and optional ID.
 */
function artists(value: unknown): value is ContentArtist[] {
  return (
    Array.isArray(value) &&
    value.every(
      (artist) =>
        object(artist) &&
        typeof artist.name === 'string' &&
        optional(artist.id, 'string')
    )
  );
}

/** Parses a normalized content row; unavailable songs and repeated occurrences remain intact.
 * @param value Unknown API row.
 * @returns Allowlisted content; throws when the response is incompatible.
 */
export function parseContentItem(value: unknown): ContentItem {
  if (
    !object(value) ||
    !['song', 'album', 'artist', 'playlist'].includes(String(value.kind)) ||
    typeof value.id !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.subtitle !== 'string' ||
    !images(value.thumbnails) ||
    !artists(value.artists)
  )
    throw new Error('Incompatible browsing response');
  for (const key of ['playlistId', 'duration', 'setVideoId'])
    if (!optional(value[key], 'string'))
      throw new Error('Incompatible browsing response');
  for (const key of ['saved', 'followed', 'editable', 'playable'])
    if (!optional(value[key], 'boolean'))
      throw new Error('Incompatible browsing response');
  if (
    !(value.videoId === null || optional(value.videoId, 'string')) ||
    !optional(value.durationSeconds, 'number') ||
    (value.durationSeconds !== undefined &&
      Number(value.durationSeconds) < 0) ||
    (value.index !== undefined &&
      (!Number.isSafeInteger(value.index) || Number(value.index) < 0))
  )
    throw new Error('Incompatible browsing response');
  return {
    kind: value.kind as ContentKind,
    id: value.id,
    title: value.title,
    subtitle: value.subtitle,
    thumbnails: value.thumbnails,
    artists: value.artists,
    videoId: value.videoId as string | null | undefined,
    playlistId: value.playlistId as string | undefined,
    duration: value.duration as string | undefined,
    durationSeconds: value.durationSeconds as number | undefined,
    index: value.index as number | undefined,
    playable: value.playable as boolean | undefined,
    setVideoId: value.setVideoId as string | undefined,
    saved: value.saved as boolean | undefined,
    followed: value.followed as boolean | undefined,
    editable: value.editable as boolean | undefined,
  };
}

/** Parses a page/detail document and rejects a detail from another resource.
 * @param value Unknown API response.
 * @param expected Optional selected detail identity.
 * @returns Validated page with server indices and opaque continuation unchanged.
 */
export function parseBrowseDocument(
  value: unknown,
  expected?: { id: string; kind: ContentKind }
): BrowseDocument {
  if (
    !object(value) ||
    !Array.isArray(value.items) ||
    !(
      value.nextCursor === null ||
      (typeof value.nextCursor === 'string' && !!value.nextCursor)
    )
  )
    throw new Error('Incompatible browsing response');
  if (expected && (value.id !== expected.id || value.kind !== expected.kind))
    throw new Error('Mismatched browsing response');
  const result: BrowseDocument = {
    items: value.items.map(parseContentItem),
    nextCursor: value.nextCursor as string | null,
  };
  if (value.sections !== undefined) {
    if (!Array.isArray(value.sections))
      throw new Error('Incompatible browsing response');
    result.sections = value.sections.map((section) => {
      if (
        !object(section) ||
        typeof section.title !== 'string' ||
        !Array.isArray(section.items)
      )
        throw new Error('Incompatible browsing response');
      return {
        title: section.title,
        items: section.items.map(parseContentItem),
      };
    });
  }
  for (const key of [
    'id',
    'title',
    'subtitle',
    'description',
    'playlistId',
  ] as const) {
    if (!optional(value[key], 'string'))
      throw new Error('Incompatible browsing response');
    if (typeof value[key] === 'string') result[key] = value[key];
  }
  if (value.kind !== undefined) {
    if (!['song', 'album', 'artist', 'playlist'].includes(String(value.kind)))
      throw new Error('Incompatible browsing response');
    result.kind = value.kind as ContentKind;
  }
  for (const key of ['saved', 'followed', 'editable'] as const) {
    if (!optional(value[key], 'boolean'))
      throw new Error('Incompatible browsing response');
    if (typeof value[key] === 'boolean') result[key] = value[key];
  }
  if (value.thumbnails !== undefined) {
    if (!images(value.thumbnails))
      throw new Error('Incompatible browsing response');
    result.thumbnails = value.thumbnails;
  }
  if (value.artists !== undefined) {
    if (!artists(value.artists))
      throw new Error('Incompatible browsing response');
    result.artists = value.artists;
  }
  return result;
}

/** Adapts the documented legacy playlist metadata/track routes, preserving any enriched fields.
 * @param value Unknown playlist page.
 * @param id Optional selected playlist ID for a track page.
 * @returns Normalized data without inventing missing occurrence IDs or editability.
 */
function playlistDocument(value: unknown, id?: string): BrowseDocument {
  if (!object(value) || !Array.isArray(value.items))
    throw new Error('Incompatible playlist response');
  if (value.kind === 'playlist')
    return parseBrowseDocument(
      value,
      id ? { id, kind: 'playlist' } : undefined
    );
  if (id && value.id !== id) throw new Error('Mismatched playlist response');
  const items = value.items.map((raw) => {
    if (!object(raw)) throw new Error('Incompatible playlist response');
    if (raw.kind) return parseContentItem(raw);
    return parseContentItem({
      ...raw,
      kind: id ? 'song' : 'playlist',
      id: id ? (raw.videoId ?? '') : raw.id,
      artists: raw.artists ?? [],
    });
  });
  return parseBrowseDocument({
    ...value,
    ...(id ? { id, kind: 'playlist' } : {}),
    items,
  });
}

/** Validates a write acknowledgement; submission is never promoted to verified success.
 * @param value Unknown mutation response.
 * @returns Explicit acknowledgement or throws for an incompatible response.
 */
export function parseBrowseMutation(value: unknown): BrowseMutation {
  if (
    !object(value) ||
    !['confirmed', 'submitted'].includes(String(value.status)) ||
    typeof value.verified !== 'boolean'
  )
    throw new Error('Incompatible mutation response');
  return {
    status: value.status as BrowseMutation['status'],
    verified: value.verified,
    ...(value.resource !== undefined
      ? { resource: parseBrowseDocument(value.resource) }
      : {}),
  };
}

/** Resolves documented resource paths and inputs, never accepting an arbitrary endpoint.
 * @param request Typed browse/filter inputs.
 * @param cursor Opaque continuation for exactly this resource/query.
 * @returns Relative API route and allowlisted query parameters.
 */
export function browseRoute(request: BrowseRequest, cursor?: string) {
  const params: Record<string, string | undefined> = { cursor };
  const id = request.id ? encodeURIComponent(request.id) : undefined;
  switch (request.resource) {
    case 'playlists':
    case 'liked-songs':
    case 'albums':
    case 'artists':
      return { path: `/library/${request.resource}`, params };
    case 'home':
    case 'history':
      return { path: `/${request.resource}`, params };
    case 'search':
      if (
        !request.q?.trim() ||
        !['all', 'songs', 'albums', 'artists', 'playlists'].includes(
          request.type || 'all'
        )
      )
        throw new Error('Invalid search input');
      return {
        path: '/search',
        params: { ...params, q: request.q.trim(), type: request.type || 'all' },
      };
    case 'album':
    case 'artist':
    case 'playlist':
      if (!id) throw new Error('Missing content ID');
      return {
        path:
          request.resource === 'playlist'
            ? `/library/playlists/${id}`
            : `/${request.resource}s/${id}`,
        params,
      };
    case 'artist-releases':
      if (!id || !['albums', 'singles'].includes(request.type || 'albums'))
        throw new Error('Invalid release input');
      return {
        path: `/artists/${id}/releases`,
        params: { ...params, type: request.type || 'albums' },
      };
  }
}

/** Captures all expanded browse/write operations on one scoped player client.
 * @param client Current connection/profile HTTP instance.
 * @returns Typed operations; incompatible schemas and HTTP failures reject.
 */
export function createBrowseService(client: AxiosInstance) {
  /** Checks one resource ID before constructing a mutation route.
   * @param id Server-provided identifier.
   * @returns URL-encoded ID; throws for an absent identifier.
   */
  const encoded = (id: string) => {
    if (!id) throw new Error('Missing content ID');
    return encodeURIComponent(id);
  };
  /** Posts an explicit mutation and preserves its verification level.
   * @param method HTTP write method.
   * @param url Allowlisted operation route.
   * @param data Contract-defined body.
   * @returns Mutation acknowledgement or rejects failed validation/transport.
   */
  const mutation = async (
    method: 'patch' | 'post' | 'put' | 'delete',
    url: string,
    data: unknown
  ) => {
    const response = await client.request({ method, url, data });
    return parseBrowseMutation(response.data);
  };
  return {
    /** Reads a typed page/detail without changing playback.
     * @param request Explicit resource/query.
     * @param cursor Opaque resource-scoped continuation.
     * @param signal Optional navigation cancellation.
     * @returns Validated metadata page.
     */
    async page(request: BrowseRequest, cursor?: string, signal?: AbortSignal) {
      const route = browseRoute(request, cursor);
      const { data } = await client.get(route.path, {
        params: route.params,
        signal,
      });
      if (request.resource === 'playlists' || request.resource === 'playlist')
        return playlistDocument(data, request.id);
      const kind =
        request.resource === 'album' || request.resource === 'artist'
          ? request.resource
          : undefined;
      return parseBrowseDocument(
        data,
        kind && request.id ? { id: request.id, kind } : undefined
      );
    },
    /** Submits playback with server context; acceptance is not proof of playing.
     * @param selection Exact selected song/context from validated metadata.
     * @param signal Optional navigation cancellation.
     * @returns Nothing after an explicit 202 acknowledgement.
     */
    async play(selection: PlaybackSelection, signal?: AbortSignal) {
      const { status, data } = await client.post('/playback', selection, {
        signal,
      });
      if (status !== 202 || data?.status !== 'accepted')
        throw new Error('Unexpected playback acknowledgement');
    },
    /** Queues a playable video without rebuilding its source playlist.
     * @param videoId Selected YouTube video ID.
     * @param mode Insert after current song or at queue end.
     * @returns Nothing after acknowledgement; rejects invalid input/HTTP failures.
     */
    async queue(videoId: string, mode: 'next' | 'queue') {
      if (!/^[\w-]{11}$/.test(videoId))
        throw new Error('This song is unavailable');
      await client.post('/queue/actions', { videoId, mode });
    },
    /** Creates only a private playlist through the desktop's signed-in session.
     * @param title User-entered non-empty title.
     * @returns Created playlist metadata; rejects untyped or failed responses.
     */
    async createPlaylist(title: string) {
      const error = playlistTitleError(title);
      if (error) throw new BrowseInputError(error);
      const { data } = await client.post('/library/playlists', {
        title: title.trim(),
        privacy: 'PRIVATE',
      });
      return parseBrowseMutation(data);
    },
    /** Renames an owned playlist without mutating its occurrence sequence.
     * @param id Playlist identity.
     * @param title Validated new title.
     * @returns Explicit readback/submission result; rejects invalid input or HTTP failures.
     */
    renamePlaylist: (id: string, title: string) => {
      const error = playlistTitleError(title);
      if (error) return Promise.reject(new BrowseInputError(error));
      return mutation('patch', `/library/playlists/${encoded(id)}`, {
        title: title.trim(),
      });
    },
    /** Appends every requested occurrence, including duplicate video IDs.
     * @param id Selected editable playlist.
     * @param videoIds Available video identities in requested order.
     * @returns Mutation acknowledgement, preserving independent readback status.
     */
    addTracks: (id: string, videoIds: string[]) => {
      if (
        !videoIds.length ||
        videoIds.some((videoId) => !/^[\w-]{11}$/.test(videoId))
      )
        return Promise.reject(new Error('This song is unavailable'));
      return mutation('post', `/library/playlists/${encoded(id)}/tracks`, {
        videoIds,
      });
    },
    /** Removes only the selected server occurrence.
     * @param id Selected editable playlist.
     * @param item Exact video and occurrence identities.
     * @returns Mutation acknowledgement; stale or forbidden edits reject.
     */
    removeTrack: (id: string, item: { videoId: string; setVideoId: string }) =>
      mutation('delete', `/library/playlists/${encoded(id)}/tracks`, {
        items: [item],
      }),
    /** Moves one occurrence relative to another; null explicitly means first.
     * @param id Selected editable playlist.
     * @param item Exact occurrence/predecessor identities.
     * @returns Mutation acknowledgement; no array-index guess is sent.
     */
    moveTrack: (
      id: string,
      item: { setVideoId: string; afterSetVideoId: string | null }
    ) =>
      mutation('patch', `/library/playlists/${encoded(id)}/tracks/order`, item),
    /** Applies an explicit playlist library preference.
     * @param id Server playlist identity.
     * @param saved Desired saved state.
     * @returns Independent readback/submission result.
     */
    savePlaylist: (id: string, saved: boolean) =>
      mutation('put', `/library/playlists/${encoded(id)}/saved`, { saved }),
    /** Applies an explicit saved-album preference.
     * @param id Server album identity.
     * @param saved Desired saved state.
     * @returns Independent readback/submission result.
     */
    saveAlbum: (id: string, saved: boolean) =>
      mutation('put', `/albums/${encoded(id)}/saved`, { saved }),
    /** Applies an explicit artist subscription preference.
     * @param id Server artist identity.
     * @param followed Desired followed state.
     * @returns Independent readback/submission result.
     */
    followArtist: (id: string, followed: boolean) =>
      mutation('put', `/artists/${encoded(id)}/followed`, { followed }),
  };
}

/** Produces actionable errors without displaying raw upstream/auth responses.
 * @param error Request or contract failure.
 * @returns User-facing recovery guidance.
 */
export function browseErrorMessage(error: unknown): string {
  if (error instanceof BrowseInputError) return error.message;
  if (isAxiosError(error)) {
    const code = error.response?.data?.error;
    if (code === 'UNSUPPORTED_RESPONSE')
      return 'YouTube Music returned a changed browsing format. Update Pear Desktop and retry.';
    if (code === 'PLAYER_UNAVAILABLE')
      return 'Wait for YouTube Music to finish loading in Pear Desktop, then retry.';
    if (code === 'TIMEOUT')
      return 'The desktop took too long to respond. Refresh and retry.';
    if (code === 'INVALID_CURSOR')
      return 'This browsing session expired. Refresh from start.';
    if (code === 'SIGN_IN_REQUIRED')
      return 'Sign in to YouTube Music on Pear Desktop, then retry.';
    if (code === 'NOT_FOUND')
      return 'This item is no longer available. Refresh to update your library.';
    if (error.response?.status === 404 || error.response?.status === 405)
      return 'This view requires the enhanced Pear browsing API. Update the desktop player and retry.';
    if (error.response?.status === 401)
      return 'Approve this remote in Pear Desktop, then retry.';
    if (error.response?.status === 403)
      return 'This item cannot be edited with the current desktop account.';
    if (error.response?.status === 409)
      return 'The playlist changed. Refresh before editing another occurrence.';
    if (error.response?.status === 400)
      return 'Check the title or selected songs, then retry.';
    return 'Could not reach the selected player. Check the connection and retry.';
  }
  return 'The player returned an incompatible browsing response. Refresh or update Pear Desktop.';
}
