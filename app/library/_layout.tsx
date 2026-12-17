import { Stack } from 'expo-router';
import { useTheme } from 'react-native-paper';

/** Uses the existing themed stack for playlist and song navigation.
 * @returns Library navigation with native back actions.
 */
export default function LibraryLayout() {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.background },
      }}
    />
  );
}
