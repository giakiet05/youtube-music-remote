import http from 'node:http';
import { AddressInfo } from 'node:net';

import { expect, test } from '@jest/globals';
import axios from 'axios';

import { createPlayerClient } from '../services/playerClient';

/** Starts a local fixture server without reading any saved user credentials.
 * @param listener Request handler supplied by each test.
 * @returns Origin and asynchronous cleanup.
 */
async function server(listener: http.RequestListener) {
  const instance = http.createServer(listener);
  await new Promise<void>((resolve) =>
    instance.listen(0, '127.0.0.1', resolve)
  );
  return {
    host: `http://127.0.0.1:${(instance.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        instance.close((error) => (error ? reject(error) : resolve()))
      ),
  };
}

test('no-authorization mode works without requesting a token', async () => {
  const paths: string[] = [];
  const fixture = await server((req, res) => {
    paths.push(req.url!);
    res.setHeader('Content-Type', 'application/json');
    res.end('{"ok":true}');
  });
  try {
    expect((await createPlayerClient(fixture.host).get('/song')).data.ok).toBe(
      true
    );
    expect(paths).toEqual(['/api/v1/song']);
  } finally {
    await fixture.close();
  }
});

test('authorization is scoped, concurrent 401s share approval, global Axios stays clean', async () => {
  let approvals = 0;
  const fixture = await server((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/auth/1') {
      approvals += 1;
      setTimeout(() => res.end('{"accessToken":"fixture-only"}'), 20);
    } else if (req.headers.authorization === 'Bearer fixture-only')
      res.end('{"ok":true}');
    else {
      res.statusCode = 401;
      res.end('{}');
    }
  });
  const otherHeaders: (string | undefined)[] = [];
  const other = await server((req, res) => {
    otherHeaders.push(req.headers.authorization);
    res.end('{}');
  });
  try {
    const client = createPlayerClient(fixture.host);
    await Promise.all([client.get('/song'), client.get('/queue')]);
    expect(approvals).toBe(1);
    await axios.get(other.host);
    await createPlayerClient(other.host).get('/song');
    expect(otherHeaders).toEqual([undefined, undefined]);
    await expect(client.get(other.host)).rejects.toThrow('relative API path');
    await expect(client.get('//example.com')).rejects.toThrow(
      'relative API path'
    );
  } finally {
    await fixture.close();
    await other.close();
  }
});

test('failed authorization retries once and exposes failure to the caller', async () => {
  let requests = 0;
  const fixture = await server((_req, res) => {
    requests += 1;
    res.statusCode = 401;
    res.end('{}');
  });
  try {
    await expect(
      createPlayerClient(fixture.host).get('/song')
    ).rejects.toMatchObject({ response: { status: 401 } });
    expect(requests).toBe(2);
  } finally {
    await fixture.close();
  }
});

test('socket URL uses this player authorization and no-auth stays token-free', async () => {
  const protectedPlayer = await server((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/auth/1') res.end('{"accessToken":"socket-fixture"}');
    else if (req.headers.authorization === 'Bearer socket-fixture')
      res.end('{}');
    else {
      res.statusCode = 401;
      res.end('{}');
    }
  });
  const openPlayer = await server((_req, res) => res.end('{}'));
  try {
    const protectedUrl = new URL(
      await createPlayerClient(protectedPlayer.host).getWebSocketUrl()
    );
    expect(protectedUrl.protocol).toBe('ws:');
    expect(protectedUrl.searchParams.get('token')).toBe('socket-fixture');
    const openUrl = new URL(
      await createPlayerClient(openPlayer.host).getWebSocketUrl()
    );
    expect(openUrl.search).toBe('');
  } finally {
    await protectedPlayer.close();
    await openPlayer.close();
  }
});
