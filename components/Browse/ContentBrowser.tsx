import { useRef, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import { Href, router } from 'expo-router';
import { FlatList, Image, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Dialog,
  List,
  Portal,
  Text,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TextDialog } from '@/components';
import {
  browseQueryKey,
  useBrowseConnection,
  useBrowseDocument,
} from '@/hooks/useBrowse';
import { useBrowseActions } from '@/hooks/useBrowseActions';
import { useNowPlaying } from '@/hooks/useNowPlaying';
import {
  BrowseDocument,
  BrowseRequest,
  ContentItem,
} from '@/schemas/browseSchema';
import { browseErrorMessage, playlistTitleError } from '@/services/browse';
import {
  PlaybackContext,
  browsePlayback,
  browseRows,
  playableSong,
  playlistMove,
} from '@/utils/browse';

import { ContentRow, ContentRowAction } from './ContentRow';
import { PlaylistPicker } from './PlaylistPicker';

/** Opens only allowlisted content routes using IDs supplied by validated metadata.
 * @param item Album, artist or playlist to inspect.
 * @returns Nothing; songs are handled by the owning controller instead.
 */
export function openBrowseItem(item: ContentItem) {
  if (item.kind === 'song' || !item.id) return;
  router.push({
    pathname: '/browse/[kind]/[id]',
    params: { kind: item.kind, id: item.id, title: item.title },
  } as Href);
}

/** Creates a full-detail card without manufacturing a missing playlist/album identifier.
 * @param detail Validated detail metadata.
 * @param request Selected detail identity.
 * @param title Display-only route fallback for legacy playlists.
 * @returns Card suitable for an explicit play-all action.
 */
function detailItem(
  detail: BrowseDocument,
  request: BrowseRequest,
  title: string
): ContentItem {
  return {
    kind:
      request.resource === 'album'
        ? 'album'
        : request.resource === 'artist'
          ? 'artist'
          : 'playlist',
    id: detail.id || request.id || '',
    title: detail.title || title,
    subtitle: detail.subtitle || '',
    artists: detail.artists || [],
    thumbnails: detail.thumbnails || [],
    playlistId: detail.playlistId,
    saved: detail.saved,
    followed: detail.followed,
    editable: detail.editable,
  };
}

/** Renders one account-scoped browse/detail query with shared menus and verified mutation feedback.
 * @param props Captured player, resource/query and optional display-only title.
 * @returns Complete loading/empty/error/continuation/edit UI; browsing itself never changes playback.
 */
export function ContentBrowser({
  connection,
  request,
  title = 'Music',
}: {
  connection: ReturnType<typeof useBrowseConnection>;
  request: BrowseRequest;
  title?: string;
}) {
  const query = useBrowseDocument(connection, request);
  const actions = useBrowseActions(connection);
  const queryClient = useQueryClient();
  const { bottom } = useSafeAreaInsets();
  const { data: currentSong } = useNowPlaying();
  const [addSong, setAddSong] = useState<ContentItem | null>(null);
  const [removeSong, setRemoveSong] = useState<ContentItem | null>(null);
  const [textDialog, setTextDialog] = useState<'create' | 'rename' | null>(
    null
  );
  const loadingMore = useRef(false);
  const pages = query.data?.pages || [];
  const detail = pages[0];
  const rows = browseRows(
    pages,
    request.resource === 'album' || request.resource === 'playlist'
  );
  const tracks = rows.flatMap((row) =>
    row.item?.kind === 'song' ? [row.item] : []
  );
  const [selectedHost, selectedProfile] = JSON.parse(connection.scope) as [
    string,
    number,
  ];
  const isDetail = ['album', 'artist', 'playlist'].includes(request.resource);
  const context: PlaybackContext | undefined =
    request.id &&
    (request.resource === 'album' || request.resource === 'playlist')
      ? {
          kind: request.resource,
          id: request.id,
          playlistId: detail?.playlistId,
        }
      : undefined;
  const disabled = actions.busy || query.isRefetching;

  /** Restarts only this query from page one, discarding stale continuation/edit positions.
   * @returns Promise after the current resource's reset request.
   */
  const refresh = () =>
    queryClient.resetQueries({
      queryKey: browseQueryKey(connection.scope, request),
      exact: true,
    });

  /** Dispatches a contextual selection, never deriving a track's index from rendered array position.
   * @param item Exact selected row or detail header card.
   * @param shuffle Explicit play-all shuffle choice.
   * @returns Nothing; acknowledgement and observation are reported by the captured controller.
   */
  const play = (item: ContentItem, shuffle = false) => {
    if (disabled) return;
    try {
      void actions.play(
        browsePlayback(
          item,
          item.kind === 'song' ? context : undefined,
          shuffle
        ),
        context?.kind === 'album' ? detail?.playlistId : undefined
      );
    } catch {
      actions.report(
        'This song cannot be played yet. Refresh the release and retry.'
      );
    }
  };

  /** Routes one user-selected menu action to the currently captured account.
   * @param item Original content row.
   * @param action Explicit command or exact-occurrence edit.
   * @returns Nothing; destructive-to-list actions require confirmation and editability metadata.
   */
  const onAction = (item: ContentItem, action: ContentRowAction) => {
    if (disabled) return;
    if (action === 'play') {
      play(item);
      return;
    }
    if (action === 'next' || action === 'queue') {
      void actions.queue(item, action === 'next' ? 'next' : 'queue');
      return;
    }
    if (action === 'playlist') {
      setAddSong(item);
      return;
    }
    if (
      request.resource !== 'playlist' ||
      !request.id ||
      detail?.editable !== true
    )
      return;
    if (action === 'remove') {
      setRemoveSong(item);
      return;
    }
    if (action === 'up' || action === 'down') {
      try {
        const move = playlistMove(tracks, item, action);
        void actions.run(
          () => connection.browse.moveTrack(request.id!, move),
          'Playlist order updated.',
          true
        );
      } catch {
        actions.report(
          'Load or refresh the playlist before moving this occurrence.'
        );
      }
    }
  };

  /** Fetches the next opaque page once, retaining already displayed metadata on failures.
   * @returns Promise after pagination; errors remain available for retry.
   */
  const more = async () => {
    if (loadingMore.current || query.isFetching || !query.hasNextPage) return;
    loadingMore.current = true;
    try {
      await query.fetchNextPage({ cancelRefetch: false });
    } finally {
      loadingMore.current = false;
    }
  };

  /** Creates/renames only after an explicit non-empty user-entered title.
   * @param value Submitted display title.
   * @returns Promise after captured-account request and cache refresh.
   */
  const submitTitle = async (value: string) => {
    if (!value.trim() || disabled) return;
    if (textDialog === 'create')
      await actions.run(
        () => connection.browse.createPlaylist(value),
        'Private playlist created.',
        true
      );
    else if (request.id && detail?.editable)
      await actions.run(
        () => connection.browse.renamePlaylist(request.id!, value),
        'Playlist renamed.',
        true
      );
  };

  if (!connection.enabled)
    return (
      <View style={{ padding: 24 }}>
        <Text>Configure your Pear Desktop connection to browse music.</Text>
        <Button onPress={() => router.push('/settings')}>
          Connection settings
        </Button>
      </View>
    );
  const searchEmpty = request.resource === 'search' && !request.q?.trim();
  const header = (
    <View style={{ gap: 10, padding: 16 }}>
      {(isDetail || request.resource === 'artist-releases') && (
        <Text variant='labelMedium'>{`Player ${selectedProfile + 1} · ${selectedHost.replace(/^https?:\/\//, '')}`}</Text>
      )}
      {currentSong && (
        <Button
          icon='music-note'
          accessibilityLabel='Return to player'
          onPress={() => router.push('/')}
        >{`Current track: ${currentSong.title} · ${currentSong.artist}`}</Button>
      )}
      {actions.notice ? (
        <Text accessibilityLiveRegion='polite'>{actions.notice}</Text>
      ) : null}
      {isDetail && detail && (
        <>
          {detail.thumbnails?.[0] && (
            <Image
              source={{ uri: detail.thumbnails[0].url }}
              style={{
                width: 160,
                height: 160,
                borderRadius: request.resource === 'artist' ? 80 : 8,
              }}
            />
          )}
          <Text variant='headlineSmall'>{detail.title || title}</Text>
          {!!detail.subtitle && <Text>{detail.subtitle}</Text>}
          {!!detail.description && <Text>{detail.description}</Text>}
          {!!detail.artists?.length && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {detail.artists.map((artist, index) =>
                artist.id ? (
                  <Button
                    key={`${artist.id}:${index}`}
                    onPress={() =>
                      openBrowseItem({
                        kind: 'artist',
                        id: artist.id!,
                        title: artist.name,
                        subtitle: '',
                        thumbnails: [],
                        artists: [],
                      })
                    }
                  >
                    {artist.name}
                  </Button>
                ) : (
                  <Text key={`artist:${index}`}>{artist.name}</Text>
                )
              )}
            </View>
          )}
          {(request.resource === 'album' ||
            request.resource === 'playlist') && (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Button
                icon='play'
                mode='contained'
                disabled={
                  disabled || (!tracks.some(playableSong) && !query.hasNextPage)
                }
                onPress={() => play(detailItem(detail, request, title))}
              >
                Play all
              </Button>
              <Button
                icon='shuffle'
                mode='outlined'
                disabled={
                  disabled || (!tracks.some(playableSong) && !query.hasNextPage)
                }
                onPress={() => play(detailItem(detail, request, title), true)}
              >
                Shuffle
              </Button>
            </View>
          )}
          {request.resource === 'album' && request.id && (
            <Button
              disabled={disabled}
              onPress={() => {
                void actions.run(
                  () => connection.browse.saveAlbum(request.id!, !detail.saved),
                  detail.saved ? 'Album removed from library.' : 'Album saved.',
                  true
                );
              }}
            >
              {detail.saved ? 'Remove saved album' : 'Save album'}
            </Button>
          )}
          {request.resource === 'playlist' && request.id && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              <Button
                disabled={disabled}
                onPress={() => {
                  void actions.run(
                    () =>
                      connection.browse.savePlaylist(
                        request.id!,
                        !detail.saved
                      ),
                    detail.saved
                      ? 'Playlist removed from library.'
                      : 'Playlist saved.',
                    true
                  );
                }}
              >
                {detail.saved ? 'Remove saved playlist' : 'Save playlist'}
              </Button>
              {detail.editable === true && (
                <Button
                  disabled={disabled}
                  onPress={() => setTextDialog('rename')}
                >
                  Rename playlist
                </Button>
              )}
            </View>
          )}
          {request.resource === 'artist' && request.id && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button
                disabled={disabled}
                onPress={() => {
                  void actions.run(
                    () =>
                      connection.browse.followArtist(
                        request.id!,
                        !detail.followed
                      ),
                    detail.followed ? 'Artist unfollowed.' : 'Artist followed.',
                    true
                  );
                }}
              >
                {detail.followed ? 'Unfollow artist' : 'Follow artist'}
              </Button>
              <Button
                onPress={() =>
                  router.push({
                    pathname: '/browse/releases/[id]',
                    params: {
                      id: request.id,
                      type: 'albums',
                      title: detail.title || title,
                    },
                  } as Href)
                }
              >
                Albums
              </Button>
              <Button
                onPress={() =>
                  router.push({
                    pathname: '/browse/releases/[id]',
                    params: {
                      id: request.id,
                      type: 'singles',
                      title: detail.title || title,
                    },
                  } as Href)
                }
              >
                Singles
              </Button>
            </View>
          )}
        </>
      )}
      {request.resource === 'playlists' && (
        <Button
          icon='playlist-plus'
          mode='contained-tonal'
          disabled={disabled}
          onPress={() => setTextDialog('create')}
        >
          Create private playlist
        </Button>
      )}
      {!searchEmpty && (
        <Button
          icon='refresh'
          disabled={query.isFetching || actions.busy}
          onPress={() => {
            void refresh();
          }}
        >
          Refresh from start
        </Button>
      )}
    </View>
  );
  return (
    <>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        refreshing={query.isRefetching && !query.isFetchingNextPage}
        onRefresh={() => {
          if (!actions.busy && !searchEmpty) void refresh();
        }}
        contentContainerStyle={{ paddingBottom: bottom + 16 }}
        ListHeaderComponent={header}
        renderItem={({ item: row }) =>
          row.heading !== undefined ? (
            <List.Subheader>{row.heading}</List.Subheader>
          ) : (
            <ContentRow
              item={row.item}
              busy={disabled}
              current={
                row.item.kind === 'song' &&
                !!row.item.videoId &&
                row.item.videoId === currentSong?.videoId
              }
              editable={
                request.resource === 'playlist' && detail?.editable === true
              }
              canMoveUp={
                tracks.findIndex(
                  (item) => item.setVideoId === row.item.setVideoId
                ) > 0
              }
              canMoveDown={
                tracks.findIndex(
                  (item) => item.setVideoId === row.item.setVideoId
                ) <
                tracks.length - 1
              }
              onOpen={(item) => {
                if (item.kind === 'song') play(item);
                else openBrowseItem(item);
              }}
              onAction={onAction}
            />
          )
        }
        ListEmptyComponent={
          searchEmpty ? (
            <Text style={{ padding: 24 }}>
              Search songs, albums, artists and playlists.
            </Text>
          ) : query.isPending ? (
            <ActivityIndicator accessibilityLabel='Loading music' />
          ) : !query.isError ? (
            <Text style={{ padding: 24 }}>No items found.</Text>
          ) : null
        }
        ListFooterComponent={
          <View style={{ padding: 16, gap: 8 }}>
            {query.isError && (
              <>
                <Text accessibilityRole='alert'>
                  {browseErrorMessage(query.error)}
                </Text>
                <Button
                  onPress={() => {
                    void (query.isFetchNextPageError
                      ? query.fetchNextPage()
                      : query.refetch());
                  }}
                >
                  Retry
                </Button>
                <Button
                  onPress={() => {
                    void refresh();
                  }}
                >
                  Refresh from start
                </Button>
              </>
            )}
            {query.hasNextPage && !query.isError && (
              <Button
                disabled={query.isFetching}
                loading={query.isFetchingNextPage}
                onPress={more}
              >
                Load more
              </Button>
            )}
          </View>
        }
      />
      {addSong && (
        <PlaylistPicker
          connection={connection}
          busy={actions.busy}
          onDismiss={() => setAddSong(null)}
          onSelect={async (id) => {
            await actions.run(
              () => connection.browse.addTracks(id, [addSong.videoId!]),
              'Song added to playlist.',
              true
            );
          }}
        />
      )}
      {textDialog && (
        <TextDialog
          visible
          label={
            textDialog === 'create'
              ? 'Create private playlist'
              : 'Rename playlist'
          }
          value={textDialog === 'rename' ? detail?.title || title : ''}
          required
          validation={playlistTitleError}
          onDismiss={() => setTextDialog(null)}
          onSubmit={submitTitle}
        />
      )}
      {removeSong && (
        <Portal>
          <Dialog
            visible
            onDismiss={() => {
              if (!actions.busy) setRemoveSong(null);
            }}
          >
            <Dialog.Title>Remove this song occurrence?</Dialog.Title>
            <Dialog.Content>
              <Text>{removeSong.title}</Text>
              <Text>
                The selected occurrence will be removed from this playlist.
              </Text>
            </Dialog.Content>
            <Dialog.Actions>
              <Button
                disabled={actions.busy}
                onPress={() => setRemoveSong(null)}
              >
                Cancel
              </Button>
              <Button
                disabled={actions.busy}
                onPress={async () => {
                  if (
                    !request.id ||
                    !removeSong.videoId ||
                    !removeSong.setVideoId ||
                    detail?.editable !== true
                  )
                    return;
                  await actions.run(
                    () =>
                      connection.browse.removeTrack(request.id!, {
                        videoId: removeSong.videoId!,
                        setVideoId: removeSong.setVideoId!,
                      }),
                    'Song occurrence removed.',
                    true
                  );
                  setRemoveSong(null);
                }}
              >
                Remove occurrence
              </Button>
            </Dialog.Actions>
          </Dialog>
        </Portal>
      )}
    </>
  );
}
