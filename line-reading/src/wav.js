// Audio file writers used by both pages.

export function encodeWav(samples, rate) {                       // 16-bit mono PCM
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2)), str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return new Uint8Array(v.buffer);
}
export function zipOne(name, data) {                             // a zip holding one uncompressed file
  let crc = ~0; for (const b of data) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1)); } crc = ~crc >>> 0;
  const n = new TextEncoder().encode(name), local = 30 + n.length, central = 46 + n.length, z = new Uint8Array(local + data.length + central + 22), v = new DataView(z.buffer);
  const fields = o => { v.setUint16(o, 20, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, n.length, true); };
  v.setUint32(0, 0x04034b50, true); fields(4); z.set(n, 30); z.set(data, local);
  const c = local + data.length; v.setUint32(c, 0x02014b50, true); v.setUint16(c + 4, 20, true); fields(c + 6); z.set(n, c + 46);
  const e = c + central; v.setUint32(e, 0x06054b50, true); v.setUint16(e + 8, 1, true); v.setUint16(e + 10, 1, true); v.setUint32(e + 12, central, true); v.setUint32(e + 16, c, true);
  return z;
}
