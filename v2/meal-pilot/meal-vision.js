import {catalog, estimate} from './meal-model.js';

// Rank a few editable TACO references, never infer consumption. These loose
// colour prototypes are heuristics, not a trained classifier. A match can
// also be e.g. pasta or potato. Never infer a weight from projected area.
const side = 120, tile = 6, across = side / tile;
const palette = [
  // ID, family, green, red-green, green-blue, tolerances for these channels.
  ['taco-3',   'rice',    214,  4,  9, 47, 14, 17],
  ['taco-1',   'rice',    156, 32, 37, 40, 17, 21],
  ['taco-561', 'beans',    73, 46, 19, 44, 27, 24],
  ['taco-408', 'chicken', 192, 21, 26, 40, 15, 18],
  ['taco-410', 'chicken', 124, 64, 56, 52, 28, 29]
];

function tileLabel(pixels, x, y) {
  // Require local contrast throughout the tile. A plain surface and a
  // single border (e.g. a plate rim) should contribute little evidence.
  let r = 0, g = 0, b = 0, edges = 0;
  for (let dy = 0; dy < tile; dy++) {
    for (let dx = 0; dx < tile; dx++) {
      const i = 4 * ((y * tile + dy) * side + x * tile + dx);
      if (pixels[i + 3] < 250) return null;
      r += pixels[i];
      g += pixels[i + 1];
      b += pixels[i + 2];
      if (dx && Math.abs(pixels[i + 1] - pixels[i - 3]) > 8) edges++;
      if (dy && Math.abs(pixels[i + 1] - pixels[i + 1 - 4 * side]) > 8) edges++;
    }
  }
  if (edges < 12) return null;
  r /= tile * tile;
  g /= tile * tile;
  b /= tile * tile;
  // A textured grey/white surface alone is poor evidence for rice.
  if (r - b < 4 || g - b < 2) return null;
  let best = Infinity, next = Infinity, label = null;
  for (const [id, , green, rg, gb, tg, trg, tgb] of palette) {
    const distance = ((g - green) / tg) ** 2 +
      ((r - g - rg) / trg) ** 2 + ((g - b - gb) / tgb) ** 2;
    if (distance < best) {
      next = best;
      best = distance;
      label = id;
    } else next = Math.min(next, distance);
  }
  return best <= 1.2 && next - best >= 0.25 ? label : null;
}

function rankRegions(pixels) {
  // Use only the centre of the frame. Require a contiguous patch per food
  // instead of counting scattered highlights or averaging an entire plate.
  const labels = new Map();
  for (let y = 1; y < across - 1; y++) {
    for (let x = 1; x < across - 1; x++) {
      if (Math.hypot(x + 0.5 - across / 2, y + 0.5 - across / 2) > 9) continue;
      const id = tileLabel(pixels, x, y);
      if (id) labels.set(y * across + x, id);
    }
  }
  const regions = new Map();
  for (const [start, id] of labels) {
    const queue = [start];
    labels.delete(start);
    for (const pos of queue) {
      for (const key of [pos - 1, pos + 1, pos - across, pos + across]) {
        if (labels.get(key) !== id) continue;
        labels.delete(key);
        queue.push(key);
      }
    }
    if (queue.length >= 9) regions.set(id, Math.max(regions.get(id) || 0, queue.length));
  }
  const suggestions = [], families = new Set();
  for (const [id] of [...regions].sort((a, b) => b[1] - a[1])) {
    const family = palette.find(p => p[0] === id)[1];
    const item = catalog.find(c => c.id === id);
    if (!item || families.has(family)) continue;
    families.add(family);
    // TACO expresses nutrients per 100 g of edible food. Use this neutral
    // starting amount only until the user supplies the actual portion.
    const grams = 100;
    suggestions.push({id, name: item.name, grams, ...estimate(id, grams)});
  }
  return suggestions;
}

// Only use the already decoded local preview. No file names, metadata,
// image URLs or pixel data are included in the returned suggestions.
export function suggestFromPhoto(img) {
  if (!img?.complete || !img.src?.startsWith('blob:') ||
      !(img.naturalWidth >= 48 && img.naturalHeight >= 48)) return [];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    const {naturalWidth: w, naturalHeight: h} = img;
    const crop = Math.min(w, h);
    ctx.drawImage(img, (w - crop) / 2, (h - crop) / 2, crop, crop, 0, 0, side, side);
    return rankRegions(ctx.getImageData(0, 0, side, side).data);
  } catch {
    // Canvas access or decoding unsupported. Manual entry remains available.
    return [];
  } finally {
    canvas.width = canvas.height = 0;
  }
}
