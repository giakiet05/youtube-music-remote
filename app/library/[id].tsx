import { useEffect, useRef, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { FlatList, Image, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  List,
  Text,
} from 'react-native-paper';

import { LibraryFeedback } from '@/components/Library/LibraryFeedback';
import { api } from '@/configs';
import { useLibraryConnection, useLibraryTracks } from '@/hooks/useLibrary';
import { LibraryTrack } from '@/schemas/librarySchema';
import { SongInfoSchema } from '@/schemas/songInfoSchema';
import { libraryErrorMessage } from '@/services/library';
import { goBack } from '@/utils';

/** Remounts connection-specific selection state when switching players/profiles.
 * @returns Track browser bound to the current connection.
 */
export default function PlaylistScreen() {
  const connection = useLibraryConnection();
  const { id = '', title = 'Playlist' } = useLocalSearchParams<{
    id: string;
    title?: string;
  }>();
  if (!connection.enabled)
    return (
      <View style={{ flex: 1 }}>
        <Appbar.Header>
          <Appbar.BackAction onPress={goBack} />
          <Appbar.Content title={title} />
        </Appbar.Header>
        <Text style={{ padding: 24 }}>
          Configure your Pear Desktop connection to browse songs.
        </Text>
        <Button onPress={() => router.push('/settings')}>
          Connection settings
        </Button>
      </View>
    );
  return (
    <PlaylistTracks
      key={`${connection.scope}:${id}`}
      connection={connection}
      id={id}
      title={title}
    />
  );
}

/** Displays tracks and confirms accepted playback against the observed player.
 * @param props Captured connection and selected playlist metadata.
 * @returns Track list preserving global indices and unavailable song positions.
 */
function PlaylistTracks({
  connection,
  id,
  title,
}: {
  connection: ReturnType<typeof useLibraryConnection>;
  id: string;
  title: string;
}) {
  const query = useLibraryTracks(connection, id);
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [playing, setPlaying] = useState(false);
  const busy = useRef(false);
  const loadingMore = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    []
  );
  const seen = new Set<number>();
  const items = (query.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (item) => {
      if (seen.has(item.index)) return false;
      seen.add(item.index);
      return true;
    }
  );

  /** Submits the exact server row and polls observed state after acknowledgement.
   * @param track Playable row with original video ID and global index.
   * @returns Promise; failures are shown safely, never treated as confirmation.
   */
  const play = async (track: LibraryTrack) => {
    if (busy.current || !track.playable) return;
    busy.current = true;
    setPlaying(true);
    setMessage('Sending playback request…');
    const abort = new AbortController();
    controller.current = abort;
    const [host, profile] = JSON.parse(connection.scope) as [string, number];
    const client = api({ host, profile });
    try {
      await connection.service.play(id, track, abort.signal);
      if (abort.signal.aborted) return;
      setMessage(
        'Request accepted. Waiting for Pear Desktop to confirm playback…'
      );
      let observed = false;
      for (
        let attempt = 0;
        attempt < 12 && !abort.signal.aborted;
        attempt += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        // The renderer can briefly reject queue reads during navigation. Observe
        // the song independently, retaining accepted status until it matches.
        const [songResult, queueResult] = await Promise.allSettled([
          client.get<SongInfoSchema>('/song', {
            signal: abort.signal,
            timeout: 3000,
          }),
          client.get('/queue', { signal: abort.signal, timeout: 3000 }),
        ]);
        if (abort.signal.aborted) return;
        const song =
          songResult.status === 'fulfilled' ? songResult.value : undefined;
        const queue =
          queueResult.status === 'fulfilled' ? queueResult.value : undefined;
        if (song?.status === 200)
          queryClient.setQueryData(['nowPlaying'], song.data);
        if (queue?.status === 200)
          queryClient.setQueryData(['queue'], queue.data);
        if (
          song?.data?.videoId === track.videoId &&
          song.data.playlistId === id &&
          !song.data.isPaused
        ) {
          setMessage(`Playing ${track.title} on Pear Desktop.`);
          observed = true;
          break;
        }
      }
      if (!abort.signal.aborted && !observed)
        setMessage(
          'Request accepted, but playback was not confirmed. Check Pear Desktop or return to the player.'
        );
    } catch (error) {
      if (!abort.signal.aborted) setMessage(libraryErrorMessage(error));
    } finally {
      busy.current = false;
      if (!abort.signal.aborted) setPlaying(false);
    }
  };

  /** Fetches a continuation once while retaining already loaded songs.
   * @returns Promise; query state carries recoverable errors.
   */
  const loadMore = async () => {
    if (loadingMore.current || query.isFetching || !query.hasNextPage) return;
    loadingMore.current = true;
    try {
      await query.fetchNextPage({ cancelRefetch: false });
    } finally {
      loadingMore.current = false;
    }
  };
  /** Restarts an expired or edited playlist at its first metadata page.
   * @returns Nothing; query state reports refresh failures.
   */
  const refresh = () => {
    if (!playing)
      void queryClient.resetQueries({
        queryKey: ['library', connection.scope, 'tracks', id],
        exact: true,
      });
  };
  return (
    <View style={{ flex: 1 }}>
      <Appbar.Header>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content title={title} />
        <Appbar.Action
          icon='refresh'
          accessibilityLabel='Refresh songs'
          disabled={query.isFetching || playing}
          onPress={refresh}
        />
      </Appbar.Header>
      {!!message && (
        <Text accessibilityLiveRegion='polite' style={{ padding: 16 }}>
          {message}
        </Text>
      )}
      <FlatList
        data={items}
        keyExtractor={(track) => String(track.index)}
        refreshing={query.isRefetching && !query.isFetchingNextPage}
        onRefresh={refresh}
        renderItem={({ item }) => (
          <List.Item
            title={`${item.index + 1}. ${item.title}`}
            description={[
              item.subtitle,
              item.duration,
              !item.playable ? 'Unavailable' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
            disabled={!item.playable || playing || query.isRefetching}
            accessibilityRole='button'
            accessibilityState={{
              disabled: !item.playable || playing || query.isRefetching,
            }}
            accessibilityLabel={`${item.playable ? 'Play' : 'Unavailable'} ${item.title}, track ${item.index + 1}`}
            style={{ opacity: item.playable ? 1 : 0.5 }}
            onPress={() => {
              void play(item);
            }}
            left={() =>
              item.thumbnails[0] ? (
                <Image
                  source={{ uri: item.thumbnails[0].url }}
                  style={{ width: 48, height: 48, marginLeft: 16 }}
                />
              ) : (
                <List.Icon icon='music-note' />
              )
            }
          />
        )}
        ListEmptyComponent={
          query.isPending ? (
            <ActivityIndicator accessibilityLabel='Loading songs' />
          ) : !query.isError ? (
            <Text style={{ padding: 24 }}>This playlist has no songs.</Text>
          ) : null
        }
        ListFooterComponent={
          <>
            {query.isError && (
              <LibraryFeedback
                error={query.error}
                retry={() => {
                  void (query.isFetchNextPageError
                    ? query.fetchNextPage()
                    : query.refetch());
                }}
                refresh={refresh}
              />
            )}
            {query.hasNextPage && !query.isError && (
              <Button
                loading={query.isFetchingNextPage}
                disabled={query.isFetching}
                onPress={loadMore}
              >
                Load more songs
              </Button>
            )}
          </>
        }
      />
    </View>
  );
}
