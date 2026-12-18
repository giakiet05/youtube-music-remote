/** Safe service state for settings feedback; never includes a token or socket URL. */
export type RemoteMediaStatus = {
  running: boolean;
  state:
    | 'disabled'
    | 'connecting'
    | 'connected'
    | 'disconnected'
    | 'permissionDenied'
    | 'unavailable'
    | 'error';
  message?: string;
  device?: string;
  userStopped?: boolean;
};

/** Captured player/profile passed to the native service instead of a mutable global client. */
export type RemoteMediaConnection = {
  origin: string;
  device: string;
  key: string;
};

/** Builds a token-free connection; rejects malformed settings rather than starting a wrong player.
 * @param host Existing configurable player host.
 * @param port Existing port or its configured default.
 * @param profile Zero-based selected connection profile.
 * @returns Captured connection, or null while the app is not configured.
 */
export function mediaConnection(
  host: string,
  port: string,
  profile: number
): RemoteMediaConnection | null {
  if (!host.trim()) return null;
  if (
    !/^[a-zA-Z0-9.:[\]_-]+$/.test(host) ||
    !/^\d+$/.test(port) ||
    +port < 1 ||
    +port > 65535
  ) {
    throw new Error('Check the selected player host and port');
  }
  if (!Number.isInteger(profile) || profile < 0)
    throw new Error('Invalid player profile');
  const origin = `http://${host}:${port}`;
  return {
    origin,
    device: `Player ${profile + 1} · ${host}`,
    key: JSON.stringify([origin, profile]),
  };
}

/** Validates native status before allowing it to affect stored enable state or settings text.
 * @param value Unknown native module response.
 * @returns Allowlisted status; throws for an incompatible native module.
 */
export function parseMediaStatus(value: unknown): RemoteMediaStatus {
  if (!value || typeof value !== 'object')
    throw new Error('Invalid media service status');
  const data = value as Record<string, unknown>;
  const states = [
    'disabled',
    'connecting',
    'connected',
    'disconnected',
    'permissionDenied',
    'unavailable',
    'error',
  ];
  if (typeof data.running !== 'boolean' || !states.includes(String(data.state)))
    throw new Error('Invalid media service status');
  return {
    running: data.running,
    state: data.state as RemoteMediaStatus['state'],
    message: typeof data.message === 'string' ? data.message : undefined,
    device: typeof data.device === 'string' ? data.device : undefined,
    userStopped:
      typeof data.userStopped === 'boolean' ? data.userStopped : undefined,
  };
}
