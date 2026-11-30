/**
 * A UUIDv7 for an event, minted when the event is made (flame#69)
 *
 * It travels with the event into offline storage and on every resend, so
 * ember stores the event once even when an earlier try reached it before
 * failing (ember#446). ember keeps it only when it is dated between 72 h
 * before and 5 min after receipt, and mints its own otherwise.
 *
 * 48 bits of Unix milliseconds, the version, 74 random bits and the variant
 * (RFC 9562). A v7, not a v4, so ember's index stays in time order.
 */
export function eventId(now = Date.now()): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }

  // Bytes 0-5 hold the time. Division, not shifts: the ms count is past 32 bits.
  let ms = now;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = 0x70 | (bytes[6] & 0x0f);
  bytes[8] = 0x80 | (bytes[8] & 0x3f);

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
