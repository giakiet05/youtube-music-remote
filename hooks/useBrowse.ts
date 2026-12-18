import { useMemo } from 'react';

import { useInfiniteQuery } from '@tanstack/react-query';

import { api } from '@/configs';
import { BrowseRequest } from '@/schemas/browseSchema';
import { createBrowseService } from '@/services/browse';
import { nextLibraryCursor } from '@/services/library';

import { useLibraryConnection } from './useLibrary';

/** Captures the normalized browsing client alongside the existing per-profile library connection.
 * @returns Scoped client/service; addresses remain exclusively in existing connection settings.
 */
export function useBrowseConnection() {
  const connection = useLibraryConnection();
  const client = useMemo(() => {
    const [host, profile] = JSON.parse(connection.scope) as [string, number];
    return api({ host, profile });
  }, [connection.scope]);
  const browse = useMemo(() => createBrowseService(client), [client]);
  return { ...connection, client, browse };
}

/** Builds a stable query key whose data cannot cross profile, host or filter boundaries.
 * @param scope Captured connection key.
 * @param request Explicit resource/query inputs.
 * @returns Key inside the library cache that survives renderer navigation.
 */
export function browseQueryKey(scope: string, request: BrowseRequest) {
  return [
    'library',
    scope,
    'browse',
    request.resource,
    request.id || '',
    request.q || '',
    request.type || '',
  ];
}

/** Reads an opaque continuation once for the current resource and query.
 * @param connection Captured player/profile.
 * @param request Selected resource and filter.
 * @returns Infinite metadata query, with errors/retry owned by the screen.
 */
export function useBrowseDocument(
  connection: ReturnType<typeof useBrowseConnection>,
  request: BrowseRequest
) {
  return useInfiniteQuery({
    queryKey: browseQueryKey(connection.scope, request),
    queryFn: ({ pageParam, signal }) =>
      connection.browse.page(request, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last, _pages, _param, params) =>
      nextLibraryCursor(last, params),
    enabled:
      connection.enabled &&
      (request.resource !== 'search' || !!request.q?.trim()),
    retry: false,
    staleTime: 30000,
  });
}
