import { expect } from 'vitest';
import { createTextEncoderStream } from './createTextEncoderStream';

async function collect(
  input: string[],
  through: TransformStream<string, Uint8Array>,
) {
  const source = new ReadableStream<string>({
    start(controller) {
      for (const chunk of input) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });

  const out: Uint8Array[] = [];
  await source.pipeThrough(through).pipeTo(
    new WritableStream({
      write(chunk) {
        out.push(chunk);
      },
    }),
  );
  return out;
}

test('encodes each chunk like TextEncoder', async () => {
  const input = ['hello\n', '{"json":"日本語"}\n', 'emoji 👋🏼\n', ''];

  const out = await collect(input, createTextEncoderStream());

  const encoder = new TextEncoder();
  expect(out).toEqual(input.map((chunk) => encoder.encode(chunk)));
});

test('produces the same bytes as the native TextEncoderStream', async () => {
  const input = ['data: hello\n\n', 'data: « ümlauts & 中文 »\n\n', '👨‍👩‍👧‍👦'];

  const ours = await collect(input, createTextEncoderStream());
  const native = await collect(input, new TextEncoderStream());

  const concat = (chunks: Uint8Array[]) =>
    Buffer.concat(chunks.map((c) => Buffer.from(c)));
  expect(concat(ours)).toEqual(concat(native));
});
