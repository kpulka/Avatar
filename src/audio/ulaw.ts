/** G.711 mu-law to 16-bit PCM, little endian. Telephone agents answer in `ulaw_8000`. */
export function ulawToPcm16(bytes: Uint8Array): Uint8Array {
  const pcm = new Uint8Array(bytes.length * 2);
  const view = new DataView(pcm.buffer);
  bytes.forEach((byte, i) => {
    const u = ~byte & 0xff; // the standard transmits all bits inverted
    const magnitude = (((u & 0x0f) << 3) + 0x84) << ((u & 0x70) >> 4);
    view.setInt16(i * 2, u & 0x80 ? 0x84 - magnitude : magnitude - 0x84, true);
  });
  return pcm;
}
