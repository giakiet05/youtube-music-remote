import { useRef } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { FlatList, Image, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  List,
  Text,
} from 'react-native-paper';

import { LibraryFeedback } from '@/components/Library/LibraryFeedback';
import { useLibraryConnection, useLibraryPlaylists } from '@/hooks/useLibrary';
import { goBack } from '@/utils';

/** Browses account playlists without changing the desktop player.
 * @returns Paged library with explicit retry, refresh, empty and setup states.
 */
export default function LibraryScreen() {
  const connection = useLibraryConnection();
  const queryClient = useQueryClient();
  const query = useLibraryPlaylists(connection);
  const loadingMore = useRef(false);
  const seen = new Set<string>();
  const items = (query.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }
  );

  /** Restarts from the first page after cursor expiry or library edits.
   * @returns Nothing; resets the query and requests a fresh first page.
   */
  const refresh = () => {
    void queryClient.resetQueries({
      queryKey: ['library', connection.scope, 'playlists'],
      exact: true,
    });
  };

  /** Serializes continuation taps so the same page cannot be appended twice.
   * @returns Promise that settles when fetching finishes; errors stay in query state.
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

  return (
    <View style={{ flex: 1 }}>
      <Appbar.Header>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content title='Playlists' />
        <Appbar.Action
          icon='refresh'
          accessibilityLabel='Refresh playlists'
          disabled={query.isFetching}
          onPress={refresh}
        />
      </Appbar.Header>
      {!connection.enabled ? (
        <View style={{ padding: 24 }}>
          <Text>
            Configure your Pear Desktop connection to browse playlists.
          </Text>
          <Button onPress={() => router.push('/settings')}>
            Connection settings
          </Button>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          refreshing={query.isRefetching && !query.isFetchingNextPage}
          onRefresh={refresh}
          renderItem={({ item }) => (
            <List.Item
              title={item.title}
              description={item.subtitle}
              accessibilityRole='button'
              accessibilityLabel={`Open playlist ${item.title}`}
              onPress={() =>
                router.push({
                  pathname: '/library/[id]',
                  params: { id: item.id, title: item.title },
                })
              }
              left={() =>
                item.thumbnails[0] ? (
                  <Image
                    source={{ uri: item.thumbnails[0].url }}
                    style={{ width: 56, height: 56, marginLeft: 16 }}
                  />
                ) : (
                  <List.Icon icon='playlist-music' />
                )
              }
            />
          )}
          ListEmptyComponent={
            query.isPending ? (
              <ActivityIndicator accessibilityLabel='Loading playlists' />
            ) : !query.isError ? (
              <Text style={{ padding: 24 }}>
                No playlists found in this account.
              </Text>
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
                  Load more playlists
                </Button>
              )}
            </>
          }
        />
      )}
    </View>
  );
}
