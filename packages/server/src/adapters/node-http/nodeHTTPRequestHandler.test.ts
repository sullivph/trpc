// @vitest-environment node

import * as http from 'http';
import { expect, vi } from 'vitest';
import { initTRPC } from '../../@trpc/server';
import { nodeHTTPRequestHandler } from './nodeHTTPRequestHandler';

test('resolves when the client disconnects during a backpressured response', async () => {
  const t = initTRPC.create();
  const router = t.router({
    // large enough to exceed the socket buffers and trigger backpressure
    big: t.procedure.query(() => '0'.repeat(8 * 1024 * 1024)),
  });

  let handlerPromise: Promise<void> | null = null;
  let serverRes: http.ServerResponse | null = null;

  const server = http.createServer((req, res) => {
    serverRes = res;
    handlerPromise = nodeHTTPRequestHandler({
      router,
      req,
      res,
      path: 'big',
    });
  });
  server.listen(0);
  const port = (server.address() as any).port as number;

  const clientRes = await new Promise<http.IncomingMessage>(
    (resolve, reject) => {
      const req = http.request({ port, path: '/big' }, resolve);
      req.on('error', reject);
      req.end();
    },
  );

  // Don't consume the body so the server's write buffer fills up and
  // `res.write()` returns `false`
  clientRes.pause();
  await vi.waitFor(() => {
    expect(serverRes!.writableNeedDrain).toBe(true);
  });

  // Sever the connection while the server is waiting for 'drain' - the
  // response now emits 'close' without ever emitting 'drain' or 'finish'
  clientRes.destroy();

  // Without 'close' handling in the adapter, both of these hang forever
  await handlerPromise!;
  await vi.waitFor(() => {
    expect(serverRes!.writableEnded).toBe(true);
  });

  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});
