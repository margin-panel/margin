/**
 * Generates the extension icons.
 *
 * Chrome wants raster icons, and pulling in an image library to draw four flat
 * shapes would be a poor trade, so this writes the PNGs directly. Run it with
 * `npm run icons` after changing the mark.
 *
 * The mark: a burnt-umber page with a cream margin rule down it and three
 * ruled lines beside it — the extension's name, drawn.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZES = [16, 32, 48, 128];
const UMBER = [154, 79, 38, 255];
const CREAM = [246, 241, 231, 255];

/* --------------------------------------------------------------- PNG output */

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);

  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, crc]);
}

function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bits per channel
  header[9] = 6; // truecolour with alpha

  const stride = size * 4;
  const raw = Buffer.alloc(size * (stride + 1));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: none
    for (let i = 0; i < stride; i += 1) raw[rowStart + 1 + i] = pixels[y * stride + i];
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ------------------------------------------------------------------ drawing */

function fill(pixels, size, colour) {
  for (let i = 0; i < pixels.length; i += 4) {
    [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]] = colour;
  }
}

/** Draw a rectangle in fractions of the icon's size, so one mark scales to all four. */
function rect(pixels, size, { x, y, w, h }, colour) {
  const left = Math.round(x * size);
  const top = Math.round(y * size);
  const right = Math.min(size, left + Math.max(1, Math.round(w * size)));
  const bottom = Math.min(size, top + Math.max(1, Math.round(h * size)));

  for (let py = Math.max(0, top); py < bottom; py += 1) {
    for (let px = Math.max(0, left); px < right; px += 1) {
      const i = (py * size + px) * 4;
      [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]] = colour;
    }
  }
}

function drawIcon(size) {
  const pixels = new Uint8Array(size * size * 4);
  fill(pixels, size, UMBER);

  // The margin rule.
  rect(pixels, size, { x: 0.28, y: 0.15, w: 0.055, h: 0.7 }, CREAM);

  // Three ruled lines beside it, the last one short like a list trailing off.
  rect(pixels, size, { x: 0.44, y: 0.26, w: 0.38, h: 0.08 }, CREAM);
  rect(pixels, size, { x: 0.44, y: 0.46, w: 0.38, h: 0.08 }, CREAM);
  rect(pixels, size, { x: 0.44, y: 0.66, w: 0.22, h: 0.08 }, CREAM);

  return encodePng(size, pixels);
}

const iconsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(iconsDir, { recursive: true });

for (const size of SIZES) {
  const file = join(iconsDir, `icon-${size}.png`);
  writeFileSync(file, drawIcon(size));
  console.log(`wrote ${file}`);
}
