import { useState } from 'react';

import { Image, View } from 'react-native';
import { IconButton, List, Menu, Text, useTheme } from 'react-native-paper';

import { ContentItem } from '@/schemas/browseSchema';
import { playableSong } from '@/utils/browse';

/** Commands a screen can offer without embedding player or mutation logic in a row. */
export type ContentRowAction =
  'play' | 'next' | 'queue' | 'playlist' | 'remove' | 'up' | 'down';

/** Displays normalized metadata and common menus while preserving unavailable song positions.
 * @param props Validated item and captured screen-owned navigation/action callbacks.
 * @returns A themed, accessible row; no request occurs until a user action.
 */
export function ContentRow({
  item,
  onOpen,
  onAction,
  busy,
  current,
  editable,
  canMoveUp,
  canMoveDown,
}: {
  item: ContentItem;
  onOpen: (item: ContentItem) => void;
  onAction: (item: ContentItem, action: ContentRowAction) => void;
  busy: boolean;
  current: boolean;
  editable?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const theme = useTheme();
  const song = item.kind === 'song';
  const available = playableSong(item);
  const canPlay =
    available || item.kind === 'album' || item.kind === 'playlist';

  /** Closes the menu before dispatching one explicit screen-owned action.
   * @param action Selected action kind.
   * @returns Nothing; the parent reports request/verification feedback.
   */
  const select = (action: ContentRowAction) => {
    setMenu(false);
    onAction(item, action);
  };
  return (
    <List.Item
      title={`${song && item.index !== undefined ? `${item.index + 1}. ` : ''}${item.title}`}
      description={[
        item.subtitle,
        item.duration,
        song && !available ? 'Unavailable' : '',
        current ? 'Current video on player' : '',
      ]
        .filter(Boolean)
        .join(' · ')}
      descriptionNumberOfLines={2}
      accessibilityRole='button'
      accessibilityLabel={`${song ? (available ? 'Play' : 'Unavailable') : 'Open'} ${item.title}`}
      accessibilityState={{ disabled: busy || (song && !available) }}
      onPress={() => {
        if (!busy && (!song || available)) onOpen(item);
      }}
      style={{
        backgroundColor: current ? theme.colors.secondaryContainer : undefined,
      }}
      left={() => (
        <View
          style={{
            opacity: song && !available ? 0.5 : 1,
            marginLeft: 16,
            justifyContent: 'center',
          }}
        >
          {item.thumbnails[0] ? (
            <Image
              source={{ uri: item.thumbnails[0].url }}
              style={{
                width: 52,
                height: 52,
                borderRadius: item.kind === 'artist' ? 26 : 4,
              }}
            />
          ) : (
            <List.Icon
              icon={
                item.kind === 'artist'
                  ? 'account-music'
                  : song
                    ? 'music-note'
                    : 'album'
              }
            />
          )}
        </View>
      )}
      right={() => (
        <Menu
          visible={menu}
          onDismiss={() => setMenu(false)}
          anchor={
            <IconButton
              icon='dots-vertical'
              accessibilityLabel={`More actions for ${item.title}`}
              onPress={() => setMenu(true)}
              disabled={busy}
            />
          }
        >
          {canPlay && (
            <Menu.Item
              title='Play now'
              leadingIcon='play'
              onPress={() => select('play')}
              disabled={busy}
            />
          )}
          {song && (
            <Menu.Item
              title='Play next'
              leadingIcon='skip-next'
              onPress={() => select('next')}
              disabled={busy || !available}
            />
          )}
          {song && (
            <Menu.Item
              title='Add to queue'
              leadingIcon='playlist-plus'
              onPress={() => select('queue')}
              disabled={busy || !available}
            />
          )}
          {song && (
            <Menu.Item
              title='Add to playlist'
              leadingIcon='playlist-music'
              onPress={() => select('playlist')}
              disabled={busy || !available}
            />
          )}
          {!song && (
            <Menu.Item
              title={`Open ${item.kind}`}
              leadingIcon='open-in-new'
              onPress={() => {
                setMenu(false);
                onOpen(item);
              }}
            />
          )}
          {song && editable && (
            <Menu.Item
              title='Move up'
              leadingIcon='arrow-up'
              disabled={busy || !canMoveUp || !item.setVideoId}
              onPress={() => select('up')}
            />
          )}
          {song && editable && (
            <Menu.Item
              title='Move down'
              leadingIcon='arrow-down'
              disabled={busy || !canMoveDown || !item.setVideoId}
              onPress={() => select('down')}
            />
          )}
          {song && editable && (
            <Menu.Item
              title='Remove this occurrence'
              leadingIcon='playlist-remove'
              disabled={busy || !item.setVideoId || !item.videoId}
              onPress={() => select('remove')}
            />
          )}
          {song && !available && (
            <Text style={{ padding: 16 }}>This song cannot be played.</Text>
          )}
        </Menu>
      )}
    />
  );
}
