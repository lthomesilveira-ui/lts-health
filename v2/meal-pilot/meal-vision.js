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

// A mixed plate often has fragmented ingredients, rather than one solid
// colour patch. Use local contrast and spatial support for *groups* of
// choices. Brown pixels cannot tell beans from meat, or green ones tell
// okra from other vegetables. Never turn a match into a diary entry.
function mixedPlate(pixels) {
  const map=new Map(), block=4, shades=new Set();
  for(let top=4;top<side-4;top+=block)for(let left=4;left<side-4;left+=block){
    const counts={},tones=[];
    let texture=0;
    for(let y=top;y<top+block;y++)for(let x=left;x<left+block;x++){
      const i=4*(y*side+x);
      if(pixels[i+3]<250)continue;
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      shades.add((r>>4)*256+(g>>4)*16+(b>>4));
      const rg=r-g,gb=g-b;
      // Measure texture within small regions rather than counting each
      // silhouette as food. Ignore smooth tabletops and near-black borders.
      const lum=(r+2*g+b)/4;
      tones.push(lum);
      if(Math.abs(g-pixels[i-3])>8||Math.abs(g-pixels[i-4*side+1])>8)texture++;
      if(lum<39||lum>248)continue;
      let kind;
      if(g>163&&rg>=-5&&rg<32&&gb>=0&&gb<46&&r-b>=4)kind='light';
      else if(rg>68&&r>134&&gb<26&&g<118)kind='red';
      else if(r>=144&&rg>=24&&gb>=44&&gb>rg*.68&&b<135)kind='orange';
      else if(g>58&&gb>=17&&rg<17&&b<167)kind='green';
      else if(rg>=14&&rg<93&&gb>=0&&gb<=60&&g<171&&b<152)kind='brown';
      if(kind)counts[kind]=(counts[kind]||0)+1;
    }
    if(tones.length<12||texture<5||Math.max(...tones)-Math.min(...tones)<20)continue;
    const entry=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];
    if(!entry||entry[1]<7)continue;
    const id=top*side+left;
    if(!map.has(entry[0]))map.set(entry[0],new Set());
    map.get(entry[0]).add(id);
  }
  // Flat graphics, monochrome surfaces and swatches do not support
  // selecting a whole meal. Retain the conservative single region matcher.
  if(shades.size<40)return [];
  const present=(kind,threshold)=>{
    const hits=map.get(kind);if(!hits)return false;
    let supported=0;
    for(const id of hits)if([-block,block,-side*block,side*block].some(d=>hits.has(id+d)))supported++;
    return supported>=threshold;
  };
  const light=present('light',12),brown=present('brown',16),green=present('green',3),
    orange=present('orange',6),red=present('red',3);
  if(!brown||!(light||green&&orange))return [];
  const out=[];
  const add=(group,ids)=>{
    for(const id of ids){
      const ref=catalog.find(c=>c.id==='taco-'+id);
      if(ref)out.push({group,id:ref.id,name:ref.name,grams:100,...estimate(ref.id,100)});
    }
  };
  if(light)add('Arroz',[3,1]);
  add('Feijão e carnes',[561,328,410]);
  if(orange)add('Legumes',[64,109]);
  if(green)add('Vegetais verdes',[147,116,149,77]);
  if(red)add('Salada',[157]);
  return out;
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
    // Keep sides of a wide photo: small accompaniments are often near the rim.
    ctx.drawImage(img,0,0,w,h,0,0,side,side);
    const pixels=ctx.getImageData(0,0,side,side).data;
    const choices=mixedPlate(pixels);
    return choices.length?choices:rankRegions(pixels);
  } catch {
    // Canvas access or decoding unsupported. Manual entry remains available.
    return [];
  } finally {
    canvas.width = canvas.height = 0;
  }
}
