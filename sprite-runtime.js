// Sprite runtime: loads PNGs from ./sprites/ and composes them into
// half-block ANSI strings that blessed can render via setContent.

const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const SPRITES_DIR = path.join(__dirname, 'sprites');

// Loaded sprite catalog. Each entry: { w, h, data (RGBA Uint8) }.
const sprites = {};
let fontMeta = null;

function loadSprite(name) {
  const file = path.join(SPRITES_DIR, name + '.png');
  const png = PNG.sync.read(fs.readFileSync(file));
  return { w: png.width, h: png.height, data: png.data };
}

function loadAll() {
  if (!fs.existsSync(SPRITES_DIR)) {
    throw new Error('sprites/ not found — run `npm run build-sprites`');
  }
  for (const f of fs.readdirSync(SPRITES_DIR)) {
    if (f.endsWith('.png')) {
      sprites[f.slice(0, -4)] = loadSprite(f.slice(0, -4));
    }
  }
  const fmFile = path.join(SPRITES_DIR, 'chicago-font.json');
  if (fs.existsSync(fmFile)) {
    fontMeta = JSON.parse(fs.readFileSync(fmFile, 'utf8'));
  }
}

// Canvas model: 1 byte per pixel — 0 = black, 1 = white, -1 = transparent.
function makeCanvas(w, h) {
  const data = new Int8Array(w * h);
  data.fill(-1);
  return { w, h, data };
}

function pixelValue(sprite, sx, sy) {
  const i = (sy * sprite.w + sx) * 4;
  if (sprite.data[i + 3] === 0) return -1; // transparent
  return sprite.data[i] > 127 ? 1 : 0;
}

function blit(canvas, sprite, dx, dy) {
  for (let y = 0; y < sprite.h; y++) {
    const cy = dy + y;
    if (cy < 0 || cy >= canvas.h) continue;
    for (let x = 0; x < sprite.w; x++) {
      const cx = dx + x;
      if (cx < 0 || cx >= canvas.w) continue;
      const v = pixelValue(sprite, x, y);
      if (v === -1) continue;
      canvas.data[cy * canvas.w + cx] = v;
    }
  }
}

function blitTiled(canvas, sprite, dx, dy, width) {
  for (let x = 0; x < width; x += sprite.w) {
    blit(canvas, sprite, dx + x, dy);
  }
}

function fillRect(canvas, x, y, w, h, val) {
  for (let yy = y; yy < y + h; yy++) {
    if (yy < 0 || yy >= canvas.h) continue;
    for (let xx = x; xx < x + w; xx++) {
      if (xx < 0 || xx >= canvas.w) continue;
      canvas.data[yy * canvas.w + xx] = val;
    }
  }
}

// Stamp Chicago text. Treats font pixels as ink — black pixels become `fg`,
// white pixels leave the canvas alone (so the title plate shows through).
function blitText(canvas, text, dx, dy, opts) {
  opts = opts || {};
  const fg = opts.fg !== undefined ? opts.fg : 0;
  if (!fontMeta) return;
  const sheet = sprites['chicago-font'];
  let cx = dx;
  for (const raw of text) {
    const ch = raw.toUpperCase();
    let idx = fontMeta.chars.indexOf(ch);
    if (idx < 0) idx = fontMeta.chars.indexOf(' ');
    const srcX = idx * fontMeta.stride;
    for (let y = 0; y < fontMeta.glyphH; y++) {
      const cy = dy + y;
      if (cy < 0 || cy >= canvas.h) continue;
      for (let x = 0; x < fontMeta.glyphW; x++) {
        const v = pixelValue(sheet, srcX + x, y);
        if (v === 0) {
          const px = cx + x;
          if (px >= 0 && px < canvas.w) canvas.data[cy * canvas.w + px] = fg;
        }
      }
    }
    cx += fontMeta.glyphW + 1;
  }
}

function textWidth(text) {
  if (!fontMeta) return 0;
  return text.length * (fontMeta.glyphW + 1) - 1;
}

// Pack pairs of pixel rows into half-block (`▀`) cells with blessed color tags.
// Returns an array of strings, one per terminal row (2 pixel rows each).
function canvasToBlessed(canvas, opts) {
  opts = opts || {};
  const blank = opts.blank || ' ';
  const transparentFg = opts.transparentFg || null;
  const transparentBg = opts.transparentBg || null;
  const lines = [];
  for (let y = 0; y < canvas.h; y += 2) {
    let line = '';
    for (let x = 0; x < canvas.w; x++) {
      const t = canvas.data[y * canvas.w + x];
      const b = (y + 1 < canvas.h) ? canvas.data[(y + 1) * canvas.w + x] : -1;
      if (t === -1 && b === -1) { line += blank; continue; }
      const fg = t === -1
        ? (transparentFg || 'white')
        : (t === 1 ? 'white' : 'black');
      const bg = b === -1
        ? (transparentBg || 'white')
        : (b === 1 ? 'white' : 'black');
      line += '{' + fg + '-fg}{' + bg + '-bg}▀{/}';
    }
    lines.push(line);
  }
  return lines;
}

module.exports = {
  loadAll, sprites,
  makeCanvas, blit, blitTiled, fillRect, blitText, textWidth,
  canvasToBlessed,
  get fontMeta() { return fontMeta; },
};
