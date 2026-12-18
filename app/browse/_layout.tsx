import { Stack } from 'expo-router';
import { useTheme } from 'react-native-paper';

/** Inherits the selected app theme for every normalized browsing/detail screen.
 * @returns Existing Expo stack navigation with screen-owned accessible headers.
 */
export default function BrowseLayout() {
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
