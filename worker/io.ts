export class BodyLimitError extends Error {}

export async function readLimited(message: Request | Response, maxBytes: number) {
  if (Number(message.headers.get('content-length') ?? 0) > maxBytes) throw new BodyLimitError();
  const reader = message.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new BodyLimitError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export function apiReply(data: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', ...headers } });
}

export function jpegSize(bytes: Uint8Array): {width: number; height: number} | null {
  if (bytes[0] !== 255 || bytes[1] !== 216) return null;
  let position = 2;
  while (position + 3 < bytes.length && bytes[position++] === 255) {
    while (bytes[position] === 255) position++;
    const marker = bytes[position++];
    if (marker === 218 || marker === 217 || position + 2 > bytes.length) return null;
    const length = bytes[position] * 256 + bytes[position + 1];
    if (length < 2 || position + length > bytes.length) return null;
    if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker)) {
      if (length < 8) return null;
      const height = bytes[position + 3] * 256 + bytes[position + 4];
      const width = bytes[position + 5] * 256 + bytes[position + 6];
      return width && height ? {width, height} : null;
    }
    position += length;
  }
  return null;
}
