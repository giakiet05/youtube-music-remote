import { act, createElement } from 'react';

import { expect, jest, test } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axios from 'axios';
import { ReactTestRenderer, create } from 'react-test-renderer';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const settings: Record<string, unknown> = {
  ipAddress: 'player-a',
  port: '1234',
  connectionProfile: 0,
};
const requests: string[] = [];
jest.mock('../configs', () => ({
  useSettingAtom: (key: string) => [settings[key]],
  api: ({ host, profile }: { host: string; profile: number }) =>
    axios.create({
      adapter: async (config) => {
        requests.push(`${host}:${profile}`);
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: {},
          data: {
            items: [
              {
                id: `PL_${profile}`,
                title: `${host}:${profile}`,
                subtitle: '',
                thumbnails: [],
              },
            ],
            nextCursor: null,
          },
        };
      },
    }),
}));
const { useLibraryConnection, useLibraryPlaylists } = jest.requireActual<
  typeof import('../hooks/useLibrary')
>('../hooks/useLibrary');

/** Captures the actual query result after rendering each profile.
 * @returns No visible output; tests inspect captured account-specific titles.
 */
function Probe() {
  const connection = useLibraryConnection();
  const query = useLibraryPlaylists(connection);
  const titles =
    query.data?.pages.flatMap((page) => page.items.map((item) => item.title)) ??
    [];
  return createElement('result', { titles });
}

test('real query caches isolate both profile and host without leaking old account rows', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  let tree!: ReactTestRenderer;
  /** Renders the probe and flushes query observer notifications.
   * @returns Promise resolving after React Query publishes the next result.
   */
  const render = async () => {
    await act(async () => {
      const element = (
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>
      );
      if (tree) tree.update(element as unknown as Parameters<typeof create>[0]);
      else tree = create(element as unknown as Parameters<typeof create>[0]);
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  };
  try {
    await render();
    expect(tree.root.findByType('result' as any).props.titles).toEqual([
      'http://player-a:1234:0',
    ]);
    settings.connectionProfile = 1;
    await render();
    expect(tree.root.findByType('result' as any).props.titles).toEqual([
      'http://player-a:1234:1',
    ]);
    settings.ipAddress = 'player-b';
    await render();
    expect(tree.root.findByType('result' as any).props.titles).toEqual([
      'http://player-b:1234:1',
    ]);
    expect(requests).toEqual([
      'http://player-a:1234:0',
      'http://player-a:1234:1',
      'http://player-b:1234:1',
    ]);
    expect(client.getQueryCache().getAll()).toHaveLength(3);
  } finally {
    await act(async () => tree.unmount());
    client.clear();
  }
});
