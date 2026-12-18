import { useRef } from 'react';

import { FlatList } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Dialog,
  List,
  Portal,
  Text,
} from 'react-native-paper';

import { useBrowseConnection, useBrowseDocument } from '@/hooks/useBrowse';
import { browseErrorMessage } from '@/services/browse';

/** Lets a user choose an existing account playlist without exposing signed-in desktop secrets.
 * @param props Captured connection and selection/dismiss callbacks.
 * @returns A paged picker; selecting does not play or otherwise edit the playlist itself.
 */
export function PlaylistPicker({
  connection,
  busy,
  onSelect,
  onDismiss,
}: {
  connection: ReturnType<typeof useBrowseConnection>;
  busy: boolean;
  onSelect: (id: string) => Promise<void>;
  onDismiss: () => void;
}) {
  const query = useBrowseDocument(connection, { resource: 'playlists' });
  const pending = useRef(false);
  const seen = new Set<string>();
  const items = (query.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }
  );

  /** Serializes selection to avoid adding the same song twice on repeated taps.
   * @param id Exact selected playlist identifier.
   * @returns Promise after the screen-owned add request; feedback remains on its screen.
   */
  const select = async (id: string) => {
    if (pending.current || busy) return;
    pending.current = true;
    try {
      await onSelect(id);
      onDismiss();
    } finally {
      pending.current = false;
    }
  };
  return (
    <Portal>
      <Dialog visible onDismiss={busy ? undefined : onDismiss}>
        <Dialog.Title>Add to playlist</Dialog.Title>
        <Dialog.ScrollArea style={{ maxHeight: 380 }}>
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <List.Item
                title={item.title}
                description={[
                  item.subtitle,
                  item.editable === false ? 'Read-only' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                disabled={busy || item.editable === false}
                accessibilityRole='button'
                accessibilityLabel={`Add song to ${item.title}`}
                onPress={() => {
                  if (item.editable !== false) void select(item.id);
                }}
              />
            )}
            ListEmptyComponent={
              query.isPending ? (
                <ActivityIndicator accessibilityLabel='Loading playlist choices' />
              ) : (
                <Text style={{ padding: 16 }}>
                  No playlists found. Create one in Library first.
                </Text>
              )
            }
            ListFooterComponent={
              <>
                {query.isError && (
                  <Text accessibilityRole='alert'>
                    {browseErrorMessage(query.error)}
                  </Text>
                )}
                {query.isError && (
                  <Button
                    onPress={() => {
                      void (query.isFetchNextPageError
                        ? query.fetchNextPage()
                        : query.refetch());
                    }}
                  >
                    Retry
                  </Button>
                )}
                {query.hasNextPage && (
                  <Button
                    disabled={query.isFetching}
                    loading={query.isFetchingNextPage}
                    onPress={() => {
                      if (!query.isFetching)
                        void query.fetchNextPage({ cancelRefetch: false });
                    }}
                  >
                    Load more playlists
                  </Button>
                )}
              </>
            }
          />
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button disabled={busy} onPress={onDismiss}>
            Cancel
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
