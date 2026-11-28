/** Identity of a song file: a short hash of its bytes (FNV-1a, 32 bit, plus the length so equal prefixes do not collide). Pure. */
export function songId(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0') + (bytes.length & 0xffff).toString(16).padStart(4, '0');
}
