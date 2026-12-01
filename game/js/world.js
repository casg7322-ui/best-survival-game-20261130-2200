// The vale itself: world generation, the day/night clock, weather windows,
// and the lookups the other modules use (nearest node, nearest fire, light).
import { createRng, range, rangeInt, pick, clamp, dist } from './rng.js';

export const WORLD_W = 2600;
export const WORLD_H = 1800;
export const DAY_LEN = 100; // seconds of daylight
export const NIGHT_LEN = 50; // seconds of night
export const CYCLE = DAY_LEN + NIGHT_LEN; // one full day
export const WIN_DAY = 3; // light the pyre on day 3 to be rescued
export const VIEW_W = 1280;
export const VIEW_H = 720;

export const NODE_TREE = 'tree';
export const NODE_ROCK = 'rock';
export const NODE_BUSH = 'bush';
export const NODE_MUSHROOM = 'mushroom';
export const NODE_GRASS = 'grass';

const TREE_KINDS = ['pine', 'pine', 'pine', 'oak', 'oak'];

// Seconds of day time in [0, CYCLE); night starts at DAY_LEN.
export function timeOfDay(state) {
  return state.totalTime % CYCLE;
}

export function isNight(state) {
  return timeOfDay(state) >= DAY_LEN;
}

export function dayNumber(state) {
  return Math.floor(state.totalTime / CYCLE) + 1;
}

// 0 at dawn, 1 at noon, back toward 0 at dusk; night returns a moon value.
export function sunHeight(state) {
  const t = timeOfDay(state);
  if (t < DAY_LEN) return Math.sin((t / DAY_LEN) * Math.PI);
  return Math.sin(((t - DAY_LEN) / NIGHT_LEN) * Math.PI);
}

export function isRaining(state) {
  for (const w of state.rainWindows) {
    if (state.totalTime >= w.start && state.totalTime < w.end) return true;
  }
  return false;
}

// A fresh game state for a seed. Nothing here touches the DOM: Node can run it.
export function createGame(seed) {
  const rng = createRng(seed);
  const state = {
    seed,
    rng, // the state's own generator: creatures and shots draw from it
    totalTime: 0,
    screen: 'title', // title | play | win | over
    overReason: '',
    player: {
      x: WORLD_W / 2,
      y: WORLD_H / 2 + 120,
      hp: 100,
      hunger: 100,
      warmth: 100,
      stamina: 100,
      facing: -Math.PI / 2,
      swingT: 0, // >0 while the axe/spear swing animation plays
      swingKind: 'axe',
      hurtT: 0,
      attackCd: 0,
      gatherCd: 0,
      moving: false,
      sprinting: false,
    },
    inv: { wood: 0, stone: 0, fiber: 0, berry: 0, mushroom: 0, meat: 0, cooked: 0, hide: 0, bandage: 0 },
    hasSpear: false,
    hasTorch: false,
    selected: 0, // hotbar slot 0..4
    trees: [],
    rocks: [],
    bushes: [],
    mushrooms: [],
    grass: [],
    flowers: [],
    groundPatches: [],
    pond: { x: 0, y: 0, rx: 0, ry: 0 },
    deer: [],
    wolves: [],
    structures: [], // { type: campfire|shelter|trap|pyre, x, y, lit }
    fireflies: [],
    rainWindows: [],
    stats: { wood: 0, stone: 0, fiber: 0, berries: 0, wolvesSlain: 0, deerSlain: 0, mealsCooked: 0, crafted: 0, gathered: 0 },
    toast: '',
    toastT: 0,
    hintT: 0,
    sleepFlash: 0,
    wolfSpawnT: 0,
    deerSpawnT: 0,
    elapsed: 0,
  };
  generateWorld(state, rng);
  return state;
}

function scatter(rng, count, margin, minGap, placed) {
  const spots = [];
  let guard = 0;
  while (spots.length < count && guard < count * 40) {
    guard += 1;
    const x = range(rng, margin, WORLD_W - margin);
    const y = range(rng, margin, WORLD_H - margin);
    let ok = true;
    for (const p of placed) {
      if (dist(x, y, p.x, p.y) < minGap) { ok = false; break; }
    }
    if (!ok) continue;
    // Keep the spawn clearing open so the player never starts inside a tree.
    if (dist(x, y, WORLD_W / 2, WORLD_H / 2 + 120) < 150) continue;
    const spot = { x, y };
    spots.push(spot);
    placed.push(spot);
  }
  return spots;
}

function generateWorld(state, rng) {
  const placed = [];
  const cx = WORLD_W / 2;
  const cy = WORLD_H / 2 + 120;

  // A pond in the north-west, for the map to read at a glance.
  state.pond = { x: 560, y: 420, rx: 230, ry: 150 };

  for (const s of scatter(rng, 96, 60, 46, placed)) {
    state.trees.push({
      x: s.x, y: s.y, kind: pick(rng, TREE_KINDS),
      hits: 3, maxHits: 3, size: range(rng, 0.85, 1.25), sway: range(rng, 0, Math.PI * 2),
    });
  }
  for (const s of scatter(rng, 42, 60, 60, placed)) {
    state.rocks.push({ x: s.x, y: s.y, hits: 3, maxHits: 3, size: range(rng, 0.8, 1.3) });
  }
  for (const s of scatter(rng, 30, 60, 70, placed)) {
    state.bushes.push({ x: s.x, y: s.y, hits: 1, maxHits: 1, berries: 2, size: range(rng, 0.9, 1.2) });
  }
  for (const s of scatter(rng, 26, 60, 60, placed)) {
    state.mushrooms.push({ x: s.x, y: s.y, hits: 1, maxHits: 1, size: range(rng, 0.85, 1.2) });
  }
  for (const s of scatter(rng, 130, 40, 26, [])) {
    state.grass.push({ x: s.x, y: s.y, hits: 1, maxHits: 1, size: range(rng, 0.7, 1.3), hue: rangeInt(rng, 0, 2) });
  }
  for (const s of scatter(rng, 70, 40, 30, [])) {
    state.flowers.push({ x: s.x, y: s.y, color: pick(rng, ['#e86a8a', '#f2d06b', '#c9a7f5', '#f5f0e6']), size: range(rng, 0.8, 1.2) });
  }
  for (let i = 0; i < 46; i += 1) {
    state.groundPatches.push({
      x: range(rng, 40, WORLD_W - 40), y: range(rng, 40, WORLD_H - 40),
      rx: range(rng, 50, 150), ry: range(rng, 30, 80),
      shade: pick(rng, ['#7da05c', '#8fae62', '#6d9455', '#93b268']),
    });
  }
  // Deer herds, spread out so the hunt takes the player across the vale.
  for (let i = 0; i < 5; i += 1) {
    state.deer.push(makeDeer(state, rng, range(rng, 200, WORLD_W - 200), range(rng, 200, WORLD_H - 200)));
  }
  // Fireflies sleep in the grass until night wakes them.
  for (let i = 0; i < 60; i += 1) {
    state.fireflies.push({
      x: range(rng, 0, WORLD_W), y: range(rng, 0, WORLD_H),
      phase: range(rng, 0, Math.PI * 2), speed: range(rng, 0.4, 1.1),
    });
  }
  // Two short rain showers per run, placed by the seed.
  const r1 = range(rng, 60, 200);
  const r2 = range(rng, 260, 420);
  state.rainWindows = [
    { start: r1, end: r1 + range(rng, 12, 22) },
    { start: r2, end: r2 + range(rng, 12, 22) },
  ];
  // A few starter resources close to spawn, so the first minute teaches gathering.
  state.trees.push({ x: cx - 90, y: cy - 60, kind: 'pine', hits: 3, maxHits: 3, size: 1.1, sway: 0 });
  state.trees.push({ x: cx + 110, y: cy - 40, kind: 'oak', hits: 3, maxHits: 3, size: 1.1, sway: 1 });
  state.rocks.push({ x: cx + 60, y: cy + 130, hits: 3, maxHits: 3, size: 1.0 });
  state.bushes.push({ x: cx - 130, y: cy + 90, hits: 1, maxHits: 1, berries: 2, size: 1.0 });
  state.grass.push({ x: cx - 40, y: cy + 170, hits: 1, maxHits: 1, size: 1.0, hue: 1 });
  state.grass.push({ x: cx + 150, y: cy + 60, hits: 1, maxHits: 1, size: 1.0, hue: 0 });
  state.player.x = cx;
  state.player.y = cy;
}

export function makeDeer(state, rng, x, y) {
  return {
    x, y, hp: 40, maxHp: 40, heading: range(rng, 0, Math.PI * 2),
    speed: 62, fleeT: 0, wanderT: range(rng, 1, 4), bob: range(rng, 0, Math.PI * 2),
  };
}

export function makeWolf(state, rng, x, y) {
  return {
    x, y, hp: 60, maxHp: 60, heading: range(rng, 0, Math.PI * 2),
    speed: 148, biteCd: 0, hurtT: 0, circleT: range(rng, 0, 3),
  };
}

// The closest lit campfire to a point, or null.
export function nearestFire(state, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const s of state.structures) {
    if (s.type !== 'campfire' || !s.lit) continue;
    const d = dist(x, y, s.x, s.y);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best === null ? null : { fire: best, d: bestD };
}

// Light radius around a point: campfire glow, torch glow, or a dim night sight.
export function lightRadiusAt(state, x, y) {
  let r = 0;
  const near = nearestFire(state, x, y);
  if (near && near.d < 240) r = Math.max(r, 210 - near.d * 0.25);
  if (state.hasTorch) {
    const d = dist(x, y, state.player.x, state.player.y);
    if (d < 170) r = Math.max(r, 130 - d * 0.3);
  }
  return r;
}

// The nearest gatherable node of any kind within reach, or null.
export function nearestNode(state, x, y, maxD) {
  let best = null;
  let bestD = maxD;
  const consider = (list, kind) => {
    for (const n of list) {
      if (n.hits <= 0) continue;
      const d = dist(x, y, n.x, n.y);
      if (d < bestD) { bestD = d; best = { kind, node: n, d }; }
    }
  };
  consider(state.trees, NODE_TREE);
  consider(state.rocks, NODE_ROCK);
  consider(state.bushes, NODE_BUSH);
  consider(state.mushrooms, NODE_MUSHROOM);
  consider(state.grass, NODE_GRASS);
  return best;
}

export function countAlive(list) {
  let n = 0;
  for (const e of list) if (e.hp > 0) n += 1;
  return n;
}

export function clampToWorld(x, y) {
  return { x: clamp(x, 30, WORLD_W - 30), y: clamp(y, 30, WORLD_H - 30) };
}
