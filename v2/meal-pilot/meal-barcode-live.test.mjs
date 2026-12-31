// Opt in with: node v2/meal-pilot/meal-barcode-live.test.mjs --live
// Public catalog only. These are real EAN lookups, never diary writes.
// Open Food Facts is editable: check live entries if these reference values change.
import test from 'node:test';
import assert from 'node:assert/strict';
import {queryBarcode, validBarcode} from './meal-barcode.js';

const skip = !process.argv.includes('--live') && 'Use --live to query Open Food Facts';
const lookup = code => queryBarcode(code, AbortSignal.timeout(20000));

for (const {code, name, amount, unit, expected} of [
  {code:'7894900011517', name:/coca[ -]?cola/i, amount:350, unit:'mL', expected:[154, 37, 0, 0]},
  {code:'7891000100103', name:/leite condensado/i, amount:20, unit:'g', expected:[65, 11, 1.4, 1.6]}
]) {
  test('Open Food Facts · '+code+' · '+unit, {skip}, async () => {
    const item = await lookup(code);
    console.log(JSON.stringify(item));
    assert.equal(item.barcode, code);
    assert.match(item.food, name);
    if (unit === 'mL') {
      assert.equal(item.unitOnly, true);
      assert.equal(item.unitLabel, 'mL');
      assert.equal(item.unitCount, amount);
      assert.ok(item.grams == null, 'Volume must not be stored as mass');
    } else {
      assert.equal(item.grams, amount);
      assert.ok(!item.unitOnly);
    }
    assert.deepEqual([item.kcal, item.carbs, item.protein, item.fat], expected);
  });
}

test('Open Food Facts · 7899998726534 · valid checksum, product not found', {skip}, async () => {
  const code = '7899998726534';
  assert.ok(validBarcode(code));
  await assert.rejects(lookup(code), {message:'missing'});
});
