const encoder = new TextEncoder();

/**
 * Drop-in replacement for `new TextEncoderStream()` that encodes each chunk
 * with a plain `TextEncoder`.
 */
export function createTextEncoderStream(): TransformStream<
  string,
  Uint8Array<ArrayBuffer>
> {
  return new TransformStream<string, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      controller.enqueue(encoder.encode(chunk));
    },
  });
}
