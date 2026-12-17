import { DEFAULT_SETTINGS } from '../constants/defaultSettings';
import { createPlayerClient } from '../services/playerClient';

import { settingAtomFamily, store } from './storage';

export const API_VERSION = 'v1';
const clients = new Map<string, ReturnType<typeof createPlayerClient>>();

/** Resolves a client for the current or supplied connection/profile.
 * @param connection Optional captured connection, preventing cross-player races.
 * @returns Origin-bound HTTP client; network and authorization failures reject.
 */
export default function api(connection?: { host: string; profile: number }) {
  const host =
    connection?.host ??
    `http://${store.get(settingAtomFamily('ipAddress')) || '0.0.0.0'}:${store.get(settingAtomFamily('port')) || DEFAULT_SETTINGS.port}`;
  const profile =
    connection?.profile ?? store.get(settingAtomFamily('connectionProfile'));
  const key = JSON.stringify([host, profile]);
  let client = clients.get(key);
  if (!client) {
    client = createPlayerClient(host);
    clients.set(key, client);
  }
  return client;
}
