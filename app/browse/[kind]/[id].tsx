import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Appbar, Text } from 'react-native-paper';

import { ContentBrowser } from '@/components/Browse/ContentBrowser';
import { useBrowseConnection } from '@/hooks/useBrowse';
import { goBack } from '@/utils';

/** Routes only server-identified album/artist/playlist details, preserving profile-specific state.
 * @returns A full metadata/track/management view or a safe invalid-route message.
 */
export default function BrowseDetailScreen() {
  const {
    kind,
    id,
    title = 'Music',
  } = useLocalSearchParams<{ kind: string; id: string; title?: string }>();
  const connection = useBrowseConnection();
  const valid = kind === 'album' || kind === 'artist' || kind === 'playlist';
  return (
    <View style={{ flex: 1 }}>
      <Appbar.Header>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content title={title} />
      </Appbar.Header>
      {valid && id ? (
        <ContentBrowser
          key={`${connection.scope}:${kind}:${id}`}
          connection={connection}
          request={{ resource: kind, id }}
          title={title}
        />
      ) : (
        <Text style={{ padding: 24 }}>This content link is unavailable.</Text>
      )}
    </View>
  );
}
