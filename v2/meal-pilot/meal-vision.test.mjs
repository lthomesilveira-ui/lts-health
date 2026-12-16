import assert from 'node:assert/strict';
import {suggestFromPhoto} from './meal-vision.js';
import {catalog, estimate} from './meal-model.js';

// Deterministic synthetic pixels only. No image fixture, camera or network.
const preview = {src: 'blob:local-only', complete: true, naturalWidth: 180, naturalHeight: 120};
let pixels, blocked = false, canvas;
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    canvas = {getContext: () => ({
      drawImage(...args) {
        assert.deepEqual(args, [preview, 30, 0, 120, 120, 0, 0, 120, 120]);
      },
      getImageData() {
        if (blocked) throw new Error('Unavailable');
        return {data: pixels};
      }
    })};
    return canvas;
  }
};
function synthetic(areas, contrast = 18, alpha = 255) {
  pixels = new Uint8ClampedArray(120 * 120 * 4);
  for (let y = 0; y < 120; y++) {
    for (let x = 0; x < 120; x++) {
      const area = areas.find(([cx, cy, radius]) => Math.hypot(x - cx, y - cy) < radius);
      const delta = (x + y) % 2 ? contrast : -contrast;
      const rgb = area ? area[3].map(c => c + delta) : [245, 245, 245];
      pixels.set([...rgb, alpha], (120 * y + x) * 4);
    }
  }
  const results = suggestFromPhoto(preview);
  assert.equal(canvas.width, 0);
  assert.equal(canvas.height, 0);
  return results;
}
for (const arg of [null, {...preview, src:'https://example.invalid/'}, {...preview, complete:false}, {...preview, naturalWidth:12}]) {
  assert.deepEqual(suggestFromPhoto(arg), []);
}
assert.equal(canvas, undefined);
const rice = [226, 222, 211], beans = [119, 73, 54], grilled = [188, 124, 68];
for (const [id, rgb] of [['taco-3', rice], ['taco-1', [188, 156, 119]], ['taco-561', beans],
                         ['taco-408', [213, 192, 166]], ['taco-410', grilled]]) {
  assert.deepEqual(synthetic([[60, 60, 36, rgb]]), [
    {id, name: catalog.find(c => c.id === id).name, grams:100, ...estimate(id, 100)}
  ]);
}
const mixed = synthetic([[36, 44, 23, rice], [84, 44, 23, beans], [60, 86, 23, grilled]]);
assert.deepEqual(mixed.map(r => r.id).sort(), ['taco-3', 'taco-410', 'taco-561']);
assert.equal(synthetic([[30,60,22,rice],[90,60,22,rice]]).length, 1);
assert.deepEqual(synthetic([[60,60,36,rice]], 0), []); // flat, only one border
assert.deepEqual(synthetic([[60,60,36,rice]], 12, 0), []);
assert.deepEqual(synthetic([[60,60,36,[45,180,80]]]), []);
assert.deepEqual(synthetic([[60,60,36,[210,210,210]]]), []);
assert.deepEqual(synthetic([[60,60,6,rice]]), []);
assert.deepEqual(synthetic([[5,5,20,rice]]), []);
assert.deepEqual(synthetic([]), []);
blocked = true;
assert.deepEqual(synthetic([[60,60,36,rice]]), []);
console.log('Meal suggestions: five TACO references, multiple regions, ambiguity, manual fallback and local-only input passed.');
