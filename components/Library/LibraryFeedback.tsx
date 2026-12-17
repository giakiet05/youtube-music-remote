import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { libraryErrorMessage } from '@/services/library';

/** Displays safe, actionable library errors and optional refresh/retry actions.
 * @param props Error and caller-owned recovery callbacks.
 * @returns Accessible feedback; does not perform requests itself.
 */
export function LibraryFeedback({
  error,
  retry,
  refresh,
}: {
  error: unknown;
  retry: () => void;
  refresh?: () => void;
}) {
  return (
    <View style={{ padding: 16, gap: 8 }}>
      <Text accessibilityRole='alert'>{libraryErrorMessage(error)}</Text>
      <Button onPress={retry}>Retry</Button>
      {refresh && <Button onPress={refresh}>Refresh from start</Button>}
    </View>
  );
}
