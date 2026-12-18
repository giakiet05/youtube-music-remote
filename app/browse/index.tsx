import { useState } from 'react';

import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import {
  Appbar,
  Button,
  Chip,
  Searchbar,
  SegmentedButtons,
  Text,
} from 'react-native-paper';

import { ContentBrowser } from '@/components/Browse/ContentBrowser';
import { useSettingAtom } from '@/configs';
import { DEFAULT_SETTINGS } from '@/constants/defaultSettings';
import { useBrowseConnection } from '@/hooks/useBrowse';
import { BrowseRequest } from '@/schemas/browseSchema';
import { goBack } from '@/utils';

/** Common tab names; query resource and filters remain independently cached. */
type BrowseTab = 'home' | 'library' | 'search';

/** Shows account recommendations, complete library categories and normalized multi-kind search.
 * @returns Real desktop API views; fixtures are never used as runtime fallbacks.
 */
export default function BrowseScreen() {
  const connection = useBrowseConnection();
  const { tab: initialTab } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<BrowseTab>(
    initialTab === 'search'
      ? 'search'
      : initialTab === 'library'
        ? 'library'
        : 'home'
  );
  const [library, setLibrary] = useState<
    'playlists' | 'liked-songs' | 'albums' | 'artists'
  >('playlists');
  const [home, setHome] = useState<'home' | 'history'>('home');
  const [filter, setFilter] = useState<
    'all' | 'songs' | 'albums' | 'artists' | 'playlists'
  >('all');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [host] = useSettingAtom('ipAddress');
  const [port] = useSettingAtom('port');
  const [profile] = useSettingAtom('connectionProfile');
  const request: BrowseRequest =
    tab === 'home'
      ? { resource: home }
      : tab === 'library'
        ? { resource: library }
        : { resource: 'search', q: query, type: filter };
  const categories =
    tab === 'home'
      ? [
          { id: 'home', label: 'Recommendations' },
          { id: 'history', label: 'Recently played' },
        ]
      : tab === 'library'
        ? [
            { id: 'playlists', label: 'Playlists' },
            { id: 'liked-songs', label: 'Liked songs' },
            { id: 'albums', label: 'Albums' },
            { id: 'artists', label: 'Artists' },
          ]
        : [
            { id: 'all', label: 'All' },
            { id: 'songs', label: 'Songs' },
            { id: 'albums', label: 'Albums' },
            { id: 'artists', label: 'Artists' },
            { id: 'playlists', label: 'Playlists' },
          ];
  const selected = tab === 'home' ? home : tab === 'library' ? library : filter;

  /** Applies a typed category without changing the selected player or interrupting playback.
   * @param value Selected visible category ID.
   * @returns Nothing; React Query fetches its separate resource/filter cache.
   */
  const category = (value: string) => {
    if (tab === 'home' && (value === 'home' || value === 'history'))
      setHome(value);
    else if (
      tab === 'library' &&
      ['playlists', 'liked-songs', 'albums', 'artists'].includes(value)
    )
      setLibrary(value as typeof library);
    else if (
      tab === 'search' &&
      ['all', 'songs', 'albums', 'artists', 'playlists'].includes(value)
    )
      setFilter(value as typeof filter);
  };
  return (
    <View style={{ flex: 1 }}>
      <Appbar.Header>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content title='Browse music' />
        <Appbar.Action
          icon='cog'
          accessibilityLabel='Selected player settings'
          onPress={() => router.push('/settings')}
        />
      </Appbar.Header>
      <Text
        style={{ paddingHorizontal: 16, paddingBottom: 12 }}
        accessibilityLabel='Selected player'
      >
        {host
          ? `Player ${profile + 1} · ${host}:${port || DEFAULT_SETTINGS.port}`
          : 'No player configured'}
      </Text>
      <SegmentedButtons
        value={tab}
        onValueChange={(value) => setTab(value as BrowseTab)}
        buttons={[
          { value: 'home', label: 'Home', icon: 'home-outline' },
          {
            value: 'library',
            label: 'Library',
            icon: 'music-box-multiple-outline',
          },
          { value: 'search', label: 'Search', icon: 'magnify' },
        ]}
        style={{ marginHorizontal: 16, marginBottom: 12 }}
      />
      {tab === 'search' && (
        <View style={{ paddingHorizontal: 16, gap: 8, paddingBottom: 12 }}>
          <Searchbar
            placeholder='Songs, albums, artists, playlists'
            accessibilityLabel='Search music'
            maxLength={200}
            value={input}
            onChangeText={(value) => {
              setInput(value);
              if (!value) setQuery('');
            }}
            onSubmitEditing={() => setQuery(input.trim())}
            onIconPress={() => setQuery(input.trim())}
          />
          <Button mode='contained-tonal' onPress={() => setQuery(input.trim())}>
            Search
          </Button>
        </View>
      )}
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            gap: 8,
            paddingHorizontal: 16,
            paddingBottom: 8,
          }}
        >
          {categories.map((item) => (
            <Chip
              key={item.id}
              selected={selected === item.id}
              onPress={() => category(item.id)}
              accessibilityLabel={`${item.label} category`}
            >
              {item.label}
            </Chip>
          ))}
        </ScrollView>
      </View>
      <ContentBrowser
        key={`${connection.scope}:${JSON.stringify(request)}`}
        connection={connection}
        request={request}
      />
    </View>
  );
}
