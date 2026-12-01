// Dessine l'icône de BSSTrade (assets/icon.png, 256 px) : alvéole sombre, anneau miel, deux flèches d'échange.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hexDist = (x, y, r) => { const ax = Math.abs(x), ay = Math.abs(y), k = Math.sqrt(3) / 2; return Math.max(ax * k + ay * 0.5, ay) - r * k; };
const mix = (a, b, t) => a + (b - a) * t;
// flèche horizontale : tige + pointe, dir = +1 vers la droite, -1 vers la gauche
function inArrow(x, y, cy, dir) {
  const X = x * dir, Y = y - cy;
  if (X >= -46 && X <= 14 && Math.abs(Y) <= 9) return true;           // tige
  if (X >= 10 && X <= 46 && Math.abs(Y) <= (46 - X) * 0.78) return true; // pointe
  return false;
}
const S = 256, c = S / 2, SS = 4;
const buf = png(S, (px, py) => {
  let R = 0, G = 0, B = 0, A = 0;
  for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
    const x = px + (sx + 0.5) / SS - c, y = py + (sy + 0.5) / SS - c;
    const dBg = hexDist(x, y, 122) - 6;
    let col = null;
    if (dBg < 0) {
      const t = (y + c) / S;
      col = [mix(30, 14, t), mix(26, 12, t), mix(20, 10, t)];
      const dRing = Math.abs(hexDist(x, y, 100));
      if (dRing < 7) { const g = 1 - dRing / 7; col = [mix(col[0], 255, g), mix(col[1], mix(205, 150, (x + c) / S), g), mix(col[2], 70, g)]; }
      else if (dRing < 18) { const g = (1 - (dRing - 7) / 11) * 0.3; col = [mix(col[0], 255, g), mix(col[1], 170, g), mix(col[2], 40, g)]; }
      if (inArrow(x, y, -24, 1)) col = [255, mix(214, 160, (x + 50) / 100), 92];      // miel : ce que tu donnes
      if (inArrow(x, y, 24, -1)) col = [92, mix(215, 180, (50 - x) / 100), 255];      // bleu : ce que tu reçois
    }
    if (col) { R += col[0]; G += col[1]; B += col[2]; A += 255; }
  }
  const n = SS * SS;
  return [Math.round(R / Math.max(1, A / 255)), Math.round(G / Math.max(1, A / 255)), Math.round(B / Math.max(1, A / 255)), Math.round(A / n)];
});
fs.mkdirSync(path.join(__dirname, '..', 'assets'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), buf);
console.log('assets/icon.png', buf.length, 'octets');
