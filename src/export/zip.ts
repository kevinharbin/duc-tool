// SPDX-License-Identifier: GPL-3.0-only
/** A .zip of files stored without compression, with CRC-32 and UTF-8 names. Core spec section 8. */

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Bit 11: the names are UTF-8. */
const UTF8 = 0x0800;
/** Version 2.0 of the format, the oldest that every reader takes. */
const VERSION = 20;

export function zipStored(files: readonly { name: string; text: string }[], at: Date): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  // The format counts years from 1980.
  const date = (Math.max(0, at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  let offset = 0;
  const entries = files.map((file) => {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.text);
    const entry = { name, data, crc: crc32(data), offset };
    offset += 30 + name.length + data.length;
    return entry;
  });
  const directory = entries.reduce((sum, entry) => sum + 46 + entry.name.length, 0);
  const out = new Uint8Array(offset + directory + 22);
  const view = new DataView(out.buffer);
  let p = 0;
  const u16 = (...values: number[]) => values.forEach((value) => { view.setUint16(p, value, true); p += 2; });
  const u32 = (...values: number[]) => values.forEach((value) => { view.setUint32(p, value, true); p += 4; });
  const bytes = (data: Uint8Array) => { out.set(data, p); p += data.length; };
  /** The fields that the header of a file and its line in the directory share. */
  const shared = ({ name, data, crc }: (typeof entries)[number]) => {
    u16(VERSION, UTF8, 0, time, date);
    u32(crc, data.length, data.length);
    u16(name.length, 0);
  };
  for (const entry of entries) {
    u32(0x04034b50);
    shared(entry);
    bytes(entry.name);
    bytes(entry.data);
  }
  for (const entry of entries) {
    u32(0x02014b50);
    u16(VERSION);
    shared(entry);
    u16(0, 0, 0);
    u32(0, entry.offset);
    bytes(entry.name);
  }
  u32(0x06054b50);
  u16(0, 0, entries.length, entries.length);
  u32(directory, offset);
  u16(0);
  return out;
}
