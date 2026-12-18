import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Appbar, Text } from 'react-native-paper';

import { ContentBrowser } from '@/components/Browse/ContentBrowser';
import { useBrowseConnection } from '@/hooks/useBrowse';
import { goBack } from '@/utils';

/** Displays paged artist albums/singles as navigable release cards.
 * @returns Artist-scoped release query, preserving the actual server release IDs.
 */
export default function ArtistReleasesScreen() {
  const {
    id,
    type = 'albums',
    title = 'Artist',
  } = useLocalSearchParams<{ id: string; type?: string; title?: string }>();
  const connection = useBrowseConnection();
  return (
    <View style={{ flex: 1 }}>
      <Appbar.Header>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content
          title={`${title} · ${type === 'singles' ? 'Singles' : 'Albums'}`}
        />
      </Appbar.Header>
      {id && (type === 'albums' || type === 'singles') ? (
        <ContentBrowser
          key={`${connection.scope}:${id}:${type}`}
          connection={connection}
          request={{ resource: 'artist-releases', id, type }}
        />
      ) : (
        <Text style={{ padding: 24 }}>This release link is unavailable.</Text>
      )}
    </View>
  );
}
