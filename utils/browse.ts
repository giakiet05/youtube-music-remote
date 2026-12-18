import {
  BrowseDocument,
  ContentItem,
  PlaybackSelection,
} from '../schemas/browseSchema';

/** Context identity supplied by a selected detail page, without deriving any service ID. */
export type PlaybackContext = {
  kind: 'album' | 'playlist';
  id: string;
  playlistId?: string;
};

/** A grouped list row, retaining every occurrence and original global index. */
export type BrowseRow =
  | { key: string; heading: string; item?: never }
  | { key: string; item: ContentItem; heading?: never };

/** Converts pages into grouped rows without duplicating a page's flat and section representations.
 * @param pages Fetched pages in cursor order.
 * @param tracksOnly Use canonical detail tracks rather than recommendation shelves.
 * @returns Stable occurrence rows, preserving duplicates across shelves/pages.
 */
export function browseRows(
  pages: BrowseDocument[],
  tracksOnly = false
): BrowseRow[] {
  return pages.flatMap((page, pageIndex) => {
    if (!tracksOnly && page.sections?.length)
      return page.sections.flatMap((section, sectionIndex) => [
        { key: `${pageIndex}:${sectionIndex}:heading`, heading: section.title },
        ...section.items.map((item, index) => ({
          key: `${pageIndex}:${sectionIndex}:${index}`,
          item,
        })),
      ]);
    return page.items.map((item, index) => ({
      key: `${pageIndex}:item:${item.setVideoId || index}`,
      item,
    }));
  });
}

/** Determines whether a row can be submitted as an available song.
 * @param item Validated normalized row.
 * @returns Whether a concrete video identity is present and not marked unavailable.
 */
export function playableSong(item: ContentItem): boolean {
  return (
    item.kind === 'song' &&
    item.playable !== false &&
    typeof item.videoId === 'string' &&
    /^[\w-]{11}$/.test(item.videoId)
  );
}

/** Builds the exact playback body for a card or track, preserving album/playlist sequence.
 * @param item Selected validated content item.
 * @param context Optional parent album/playlist identity.
 * @param shuffle Explicit play-all shuffle choice.
 * @returns Contextual selection; throws for unavailable songs or missing global positions.
 */
export function browsePlayback(
  item: ContentItem,
  context?: PlaybackContext,
  shuffle = false
): PlaybackSelection {
  if (item.kind === 'album') {
    if (!item.id) throw new Error('Missing album ID');
    return { albumId: item.id, shuffle };
  }
  if (item.kind === 'playlist') {
    if (!item.playlistId && !item.id) throw new Error('Missing playlist ID');
    return { playlistId: item.playlistId || item.id, shuffle };
  }
  if (!playableSong(item)) throw new Error('This song is unavailable');
  const selection: PlaybackSelection = { videoId: item.videoId! };
  if (context) {
    if (!Number.isSafeInteger(item.index) || item.index! < 0)
      throw new Error('Refresh this release before selecting a song');
    selection.index = item.index;
    if (context.kind === 'album') selection.albumId = context.id;
    else selection.playlistId = context.playlistId || context.id;
  }
  return selection;
}

/** Computes one reversible occurrence move without using a duplicate video as its identity.
 * @param items Contiguous tracks loaded from the first page.
 * @param selected Exact occurrence selected from those tracks.
 * @param direction Requested adjacent move.
 * @returns Contract body; throws instead of guessing missing occurrence IDs.
 */
export function playlistMove(
  items: ContentItem[],
  selected: ContentItem,
  direction: 'up' | 'down'
) {
  if (!selected.setVideoId)
    throw new Error('Refresh this playlist before reordering');
  const position = items.findIndex(
    (item) => item.setVideoId === selected.setVideoId
  );
  if (position < 0) throw new Error('Refresh this playlist before reordering');
  const afterPosition = direction === 'up' ? position - 2 : position + 1;
  if (
    (direction === 'up' && position === 0) ||
    (direction === 'down' && position === items.length - 1)
  )
    throw new Error('Load more songs or choose another position');
  const afterSetVideoId =
    afterPosition < 0 ? null : items[afterPosition]?.setVideoId;
  if (afterPosition >= 0 && !afterSetVideoId)
    throw new Error('Refresh this playlist before reordering');
  return {
    setVideoId: selected.setVideoId,
    afterSetVideoId: afterSetVideoId ?? null,
  };
}
