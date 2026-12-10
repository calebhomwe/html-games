// Regression: Isle of Bells garden plots store the crop as an id string
// (p.crop = c.id, read back through CROP_BY_ID everywhere else). actPlot used to
// treat it as a crop object, so `progress >= undefined` was always false: crops could
// never be harvested and the toast read "undefined growing…".
//
// The game state lives inside an IIFE, so the real actPlot is sliced out of each
// shipped source file and run in a sandbox with recording stubs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const CROPS = [
  { id: 'carrot', e: '🥕', name: 'Carrot', seed: 10, grow: 25, value: 38 },
  { id: 'tomato', e: '🍅', name: 'Tomato', seed: 28, grow: 55, value: 85 },
  { id: 'pumpkin', e: '🎃', name: 'Pumpkin', seed: 70, grow: 110, value: 215 },
];

function load(file) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  const start = src.indexOf('function actPlot(p){');
  const end = src.indexOf('\nfunction actFurn(', start);
  assert.ok(start >= 0 && end > start, `${file}: actPlot must exist`);
  const log = { toasts: [], gifts: [], quests: [] };
  const sandbox = {
    CROPS,
    CROP_BY_ID: Object.fromEntries(CROPS.map(c => [c.id, c])),
    state: { bells: 100, tools: { can: false }, stats: { harvests: 0 } },
    log,
    tool: 'hand',
    now: 1000,
  };
  vm.createContext(sandbox);
  vm.runInContext(`
    function toast(t){ log.toasts.push(t); }
    function giveItem(item, n, at){ log.gifts.push(item); }
    function questInc(k){ log.quests.push(k); }
    function activeTool(){ return tool; }
    function nowMs(){ return now; }
    function sfx(){} function burst(){} function floatText(){} function snapshotObjects(){}
    function render(){} function renderHud(){} function rnd(){ return 0; }
    ${src.slice(start, end)}
    globalThis.actPlot = actPlot;`, sandbox);
  return sandbox;
}

for (const file of ['isle-of-bells.html', 'isle-of-bells.js']) {
  test(`${file}: a grown crop stored by id is harvested`, () => {
    const g = load(file);
    const p = { x: 3, y: 4, crop: 'carrot', progress: 25, waterUntil: 0 };
    g.actPlot(p);
    assert.equal(p.crop, null, 'plot is cleared after harvest');
    assert.equal(g.state.stats.harvests, 1);
    assert.deepEqual(g.log.quests, ['harvest']);
    assert.equal(g.log.gifts.length, 1);
    assert.deepEqual(
      { id: g.log.gifts[0].id, name: g.log.gifts[0].name, price: g.log.gifts[0].price, e: g.log.gifts[0].e },
      { id: 'carrot', name: 'Carrot', price: 38, e: '🥕' },
    );
  });

  test(`${file}: a still-growing crop names itself, never "undefined"`, () => {
    const g = load(file);
    const p = { x: 3, y: 4, crop: 'pumpkin', progress: 10, waterUntil: 0 };
    g.actPlot(p);
    assert.equal(p.crop, 'pumpkin', 'unripe crop is left alone');
    assert.equal(g.state.stats.harvests, 0);
    assert.equal(g.log.toasts.length, 1);
    assert.match(g.log.toasts[0], /^Pumpkin growing…/);
    assert.doesNotMatch(g.log.toasts[0], /undefined/);
    g.now = 0; // waterUntil in the future => "wet"
    p.waterUntil = 5000;
    g.actPlot(p);
    assert.match(g.log.toasts[1], /^Pumpkin growing… \(wet!/);
  });

  test(`${file}: the watering can waters the planted crop by name`, () => {
    const g = load(file);
    g.state.tools.can = true;
    g.tool = 'can';
    const p = { x: 1, y: 1, crop: 'tomato', progress: 5, waterUntil: 0 };
    g.actPlot(p);
    assert.equal(g.log.toasts[0], 'Tomato watered — growing 2× faster!');
    assert.equal(p.waterUntil, 1000 + 30000);
  });

  test(`${file}: an unknown crop id from an old save is cleared and replanted, not thrown on`, () => {
    const g = load(file);
    const p = { x: 1, y: 1, crop: 'mystery-seed', progress: 99, waterUntil: 7 };
    assert.doesNotThrow(() => g.actPlot(p));
    assert.ok(CROPS.some(c => c.id === p.crop), 'plot now holds a real crop');
    assert.equal(p.progress, 0);
    assert.equal(g.log.gifts.length, 0, 'nothing is harvested from a corrupt plot');
  });
}
