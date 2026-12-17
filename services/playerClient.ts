import axios, { AxiosInstance } from 'axios';

/** Player HTTP client plus an authenticated URL supplier for Pear's WebSocket. */
export type PlayerClient = AxiosInstance & {
  /** Probes API authorization before resolving the socket URL.
   * @returns Socket URL, or rejects if authorization/network access fails.
   */
  getWebSocketUrl: () => Promise<string>;
};

/** Creates an origin-bound player client with private, in-memory authorization.
 * @param host Configured HTTP origin, without an API path.
 * @returns Client that retries authorization once; HTTP/auth failures reject.
 */
export function createPlayerClient(host: string): PlayerClient {
  const client = axios.create({ baseURL: `${host}/api/v1`, timeout: 20000 });
  const auth = axios.create({ baseURL: host, timeout: 60000 });
  let token = '';
  let authentication: Promise<string> | undefined;

  client.interceptors.request.use((config) => {
    // Reject absolute URLs so player credentials cannot reach another origin.
    if (!config.url?.startsWith('/') || config.url.startsWith('//')) {
      throw new Error('Player requests require a relative API path');
    }
    config.baseURL = `${host}/api/v1`;
    if (token) config.headers.set('Authorization', `Bearer ${token}`);
    return config;
  });
  client.interceptors.response.use(undefined, async (error) => {
    const request = error.config;
    if (error.response?.status !== 401 || !request || request._retry) {
      return Promise.reject(error);
    }
    request._retry = true;
    if (!authentication) {
      authentication = auth
        .post<{ accessToken: string }>('/auth/1')
        .then(({ data }) => {
          if (!data.accessToken || typeof data.accessToken !== 'string') {
            throw new Error('Invalid player authorization response');
          }
          token = data.accessToken;
          return token;
        })
        .finally(() => {
          authentication = undefined;
        });
    }
    await authentication;
    return client.request(request);
  });
  return Object.assign(client, {
    /** Resolves the socket URL using only this player's in-memory token.
     * @returns URL accepted by Pear's existing socket authorization contract.
     */
    async getWebSocketUrl() {
      await client.get('/song');
      const socketHost = host.replace(/^http/, 'ws');
      return `${socketHost}/api/v1/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    },
  });
}
