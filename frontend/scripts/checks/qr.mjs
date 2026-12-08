/* Purpose: checks the QR encoder (src/lib/qr.js) used for the authenticator setup: the Reed–Solomon arithmetic against the
   worked example of the QR standard (1-M "01234567"), the format and version bits against their published values, and a
   round trip through a small reader written here from the standard's layout (function areas, both format copies, the
   zigzag, block de-interleaving, every block's error-correction bytes, then the byte-mode text), for a short text and a
   full otpauth link that needs version 7 or more. Run with `npm run check` from frontend/. */
import assert from 'node:assert/strict';
import { formatBits, qrMatrix, qrSvgPath, rsDivisor, rsRemainder } from '../../src/lib/qr.js';

// The standard's worked example: version 1-M, "01234567" → these 16 data codewords take these 10 error-correction codewords.
const data = [16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17];
assert.deepEqual(rsRemainder(data, rsDivisor(10)), [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
// Published format strings: M with mask 0, L with mask 0, H with mask 7.
assert.equal(formatBits(0, 0), 0b101010000010010);
assert.equal(formatBits(1, 0), 0b111011111000100);
assert.equal(formatBits(2, 7), 0b000100000111011);

const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const ALIGN = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50]
};
const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
];

function read(m) {
  const size = m.length,
    ver = (size - 17) / 4;
  assert.ok(Number.isInteger(ver) && ver >= 1 && ver <= 10, 'a version this reader knows');
  // finder patterns: a dark 7×7 ring, a light ring, a dark 3×3 core
  for (const [ox, oy] of [
    [0, 0],
    [size - 7, 0],
    [0, size - 7]
  ])
    for (let dy = 0; dy < 7; dy++)
      for (let dx = 0; dx < 7; dx++) {
        const ring = Math.min(dx, dy, 6 - dx, 6 - dy);
        assert.equal(m[oy + dy][ox + dx], ring !== 1, 'finder pattern');
      }
  for (let i = 8; i < size - 8; i++) assert.equal(m[6][i], i % 2 === 0, 'timing row');
  for (let i = 8; i < size - 8; i++) assert.equal(m[i][6], i % 2 === 0, 'timing column');
  assert.equal(m[size - 8][8], true, 'the dark module');
  // format: copy one around the top-left finder, copy two split between the other two
  const one = [],
    two = [];
  for (let i = 0; i <= 5; i++) one.push(m[i][8]);
  one.push(m[7][8], m[8][8], m[8][7]);
  for (let i = 9; i < 15; i++) one.push(m[8][14 - i]);
  for (let i = 0; i < 8; i++) two.push(m[8][size - 1 - i]);
  for (let i = 8; i < 15; i++) two.push(m[size - 15 + i][8]);
  const asNumber = bits => bits.reduce((n, b, i) => n | ((b ? 1 : 0) << i), 0);
  assert.equal(asNumber(one), asNumber(two), 'both format copies agree');
  const mask = [...Array(8).keys()].find(k => formatBits(0, k) === asNumber(one));
  assert.notEqual(mask, undefined, 'level M with a known mask');
  // function areas, from the standard's layout
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) fn[y][x] = true;
  };
  mark(0, 0, 9, 9);
  mark(size - 8, 0, 8, 9);
  mark(0, size - 8, 9, 8);
  mark(6, 0, 1, size);
  mark(0, 6, size, 1);
  const pos = ALIGN[ver];
  const corner = (ax, ay) =>
    (ax === 6 && ay === 6) || (ax === 6 && ay === pos.at(-1)) || (ax === pos.at(-1) && ay === 6);
  for (const ay of pos) for (const ax of pos) if (!corner(ax, ay)) mark(ax - 2, ay - 2, 5, 5);
  if (ver >= 7) {
    mark(size - 11, 0, 3, 6);
    mark(0, size - 11, 6, 3);
  }
  // the zigzag: two columns at a time from the right, up then down, skipping the timing column
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++)
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
        if (!fn[y][x]) bits.push(m[y][x] !== MASKS[mask](x, y));
      }
  }
  const raw = Math.floor(bits.length / 8),
    words = [];
  for (let i = 0; i < raw; i++) words.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | (b ? 1 : 0), 0));
  // de-interleave: short blocks first, each data part then its error-correction part
  const blocks = BLOCKS[ver],
    ecc = ECC[ver],
    short = blocks - (raw % blocks),
    shortData = Math.floor(raw / blocks) - ecc,
    parts = Array.from({ length: blocks }, (_, b) => ({ data: [], ecc: [], length: shortData + (b < short ? 0 : 1) }));
  let w = 0;
  for (let i = 0; i < shortData + 1; i++)
    parts.forEach(p => {
      if (i < p.length) p.data.push(words[w++]);
    });
  for (let i = 0; i < ecc; i++) parts.forEach(p => p.ecc.push(words[w++]));
  parts.forEach(p => assert.deepEqual(rsRemainder(p.data, rsDivisor(ecc)), p.ecc, 'each block checks'));
  const stream = parts.flatMap(p => p.data).flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(i => (b >> i) & 1));
  const take = n => stream.splice(0, n).reduce((a, b) => (a << 1) | b, 0);
  assert.equal(take(4), 0b0100, 'byte mode');
  const count = take(ver <= 9 ? 8 : 16),
    out = [];
  for (let i = 0; i < count; i++) out.push(take(8));
  return { text: new TextDecoder().decode(new Uint8Array(out)), ver };
}

const short = read(qrMatrix('ParishLife'));
assert.deepEqual(short, { text: 'ParishLife', ver: 1 });
const link =
  'otpauth://totp/ParishLife:someone.with.a.long.address@fixture.example?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=ParishLife&digits=6';
const long = read(qrMatrix(link));
assert.equal(long.text, link);
assert.ok(long.ver >= 7, 'the long link exercises the version information and several blocks');
assert.match(qrSvgPath(qrMatrix('x')), /^M4 4h1v1h-1z/);
console.log('qr: all assertions passed');
