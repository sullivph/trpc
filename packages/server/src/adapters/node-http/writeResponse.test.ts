import { EventEmitter } from 'events';
import { expect, vi } from 'vitest';
import type { NodeHTTPResponse } from './types';
import { writeResponseBody } from './writeResponse';

function createMockRes(opts: { needsDrain: boolean }) {
  const res = new EventEmitter() as EventEmitter &
    NodeHTTPResponse & {
      destroyed: boolean;
      writableEnded: boolean;
    };

  return Object.assign(res, {
    destroyed: false,
    writableEnded: false,
    write: vi.fn((_chunk: string | Uint8Array) => !opts.needsDrain),
    end: vi.fn(),
  });
}

function bodyFromChunks(chunks: Uint8Array<ArrayBuffer>[]) {
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
}

const chunk = () => new Uint8Array(1024);

test('writes all chunks when there is no backpressure', async () => {
  const res = createMockRes({ needsDrain: false });

  await writeResponseBody({
    res,
    signal: new AbortController().signal,
    body: bodyFromChunks([chunk(), chunk()]),
  });

  expect(res.write).toHaveBeenCalledTimes(2);
});

test('waits for drain before writing the next chunk', async () => {
  const res = createMockRes({ needsDrain: true });

  const promise = writeResponseBody({
    res,
    signal: new AbortController().signal,
    body: bodyFromChunks([chunk(), chunk()]),
  });

  await vi.waitFor(() => {
    expect(res.write).toHaveBeenCalledTimes(1);
  });

  res.emit('drain');
  await vi.waitFor(() => {
    expect(res.write).toHaveBeenCalledTimes(2);
  });

  res.emit('drain');
  await promise;
});

test('resolves when the client disconnects during a backpressured write', async () => {
  const res = createMockRes({ needsDrain: true });

  const promise = writeResponseBody({
    res,
    signal: new AbortController().signal,
    body: bodyFromChunks([chunk(), chunk()]),
  });

  await vi.waitFor(() => {
    expect(res.write).toHaveBeenCalledTimes(1);
  });

  // a client disconnect during backpressure emits 'close' but never 'drain'
  // or 'error'
  res.emit('close');

  await expect(promise).resolves.toBeUndefined();
  expect(res.write).toHaveBeenCalledTimes(1);
});

test('resolves when the connection is already gone when backpressure hits', async () => {
  const res = createMockRes({ needsDrain: true });
  res.destroyed = true;

  await expect(
    writeResponseBody({
      res,
      signal: new AbortController().signal,
      body: bodyFromChunks([chunk()]),
    }),
  ).resolves.toBeUndefined();
});

test('propagates non-abort write errors', async () => {
  const res = createMockRes({ needsDrain: true });

  const promise = writeResponseBody({
    res,
    signal: new AbortController().signal,
    body: bodyFromChunks([chunk(), chunk()]),
  });

  await vi.waitFor(() => {
    expect(res.write).toHaveBeenCalledTimes(1);
  });

  res.emit('error', new Error('boom'));

  await expect(promise).rejects.toThrow('boom');
});
