// The creatures of the vale: deer that flee, wolves that hunt at night, and
// the rules that keep both honest (wolves will not charge into firelight).
import { clamp, dist, angleTo, range } from './rng.js';
import { createRng } from './rng.js';
import { makeDeer, makeWolf, nearestFire, isNight, timeOfDay, WORLD_W, WORLD_H, DAY_LEN, CYCLE } from './world.js';
import { setToast } from './player.js';

const WOLF_NIGHT_CAP = 4;
const WOLF_SPAWN_GAP = 16; // seconds between night spawns
const WOLF_BITE = 8;
const WOLF_BITE_CD = 1.2;
const FIRE_KEEP_OUT = 185; // wolves will not enter a campfire's glow
const TORCH_KEEP_OUT = 105; // ...or close in on a lit torch

// One fixed step for every creature. `rng` is the state's own seeded generator.
export function stepCreatures(state, rng, dt) {
  const p = state.player;
  const night = isNight(state);

  // --- deer: wander, graze, flee ---
  for (const d of state.deer) {
    if (d.hp <= 0) continue;
    d.bob += dt * 6;
    d.wanderT -= dt;
    const dp = dist(d.x, d.y, p.x, p.y);
    if (dp < 140) {
      d.fleeT = 1.2;
      d.heading = angleTo(p.x, p.y, d.x, d.y);
    } else if (d.fleeT > 0) {
      d.fleeT -= dt;
    } else if (d.wanderT <= 0) {
      d.wanderT = range(rng, 1.5, 4.5);
      d.heading = range(rng, 0, Math.PI * 2);
    }
    const speed = d.fleeT > 0 ? 150 : d.speed;
    d.x += Math.cos(d.heading) * speed * dt;
    d.y += Math.sin(d.heading) * speed * dt;
    d.x = clamp(d.x, 40, WORLD_W - 40);
    d.y = clamp(d.y, 40, WORLD_H - 40);
  }
  // The herd slowly replaces itself, so the hunt never runs dry.
  state.deerSpawnT -= dt;
  const aliveDeer = state.deer.filter((d) => d.hp > 0).length;
  if (state.deerSpawnT <= 0 && aliveDeer < 5) {
    state.deerSpawnT = 25;
    const a = range(rng, 0, Math.PI * 2);
    const r = range(rng, 500, 800);
    state.deer.push(makeDeer(state, rng,
      clamp(p.x + Math.cos(a) * r, 60, WORLD_W - 60),
      clamp(p.y + Math.sin(a) * r, 60, WORLD_H - 60)));
  }

  // --- wolves: spawn at night, hunt, circle firelight, bite ---
  if (night) {
    state.wolfSpawnT -= dt;
    const aliveWolves = state.wolves.filter((w) => w.hp > 0).length;
    if (state.wolfSpawnT <= 0 && aliveWolves < WOLF_NIGHT_CAP) {
      state.wolfSpawnT = WOLF_SPAWN_GAP;
      spawnWolfNear(state, rng);
    }
  } else {
    // Dawn sends the pack back into the trees.
    for (const w of state.wolves) {
      if (w.hp <= 0) continue;
      w.heading = angleTo(p.x, p.y, w.x, w.y);
      w.x += Math.cos(w.heading) * 190 * dt;
      w.y += Math.sin(w.heading) * 190 * dt;
      if (dist(w.x, w.y, p.x, p.y) > 900) w.hp = 0;
    }
  }

  const fire = nearestFire(state, p.x, p.y);
  for (const w of state.wolves) {
    if (w.hp <= 0) continue;
    if (w.biteCd > 0) w.biteCd -= dt;
    if (w.hurtT > 0) w.hurtT -= dt;
    const dp = dist(w.x, w.y, p.x, p.y);
    const fireD = fire ? dist(w.x, w.y, fire.fire.x, fire.fire.y) : Infinity;

    // A wolf will not step into firelight or onto a lit torch.
    const keepOut = state.hasTorch ? TORCH_KEEP_OUT : 0;
    let heading;
    if (fire && fireD < FIRE_KEEP_OUT) {
      // Circle the glow, waiting for the fire to die or the prey to leave.
      w.circleT += dt;
      const a = angleTo(fire.fire.x, fire.fire.y, w.x, w.y) + 0.9;
      heading = a;
      const want = FIRE_KEEP_OUT + 12;
      const radial = fireD < want ? 1 : -0.4;
      w.x += (Math.cos(a) * 0.7 + Math.cos(angleTo(fire.fire.x, fire.fire.y, w.x, w.y)) * radial) * w.speed * 0.55 * dt;
      w.y += (Math.sin(a) * 0.7 + Math.sin(angleTo(fire.fire.x, fire.fire.y, w.x, w.y)) * radial) * w.speed * 0.55 * dt;
      w.heading = heading;
    } else if (dp < keepOut) {
      heading = angleTo(p.x, p.y, w.x, w.y);
      w.x += Math.cos(heading) * w.speed * 0.8 * dt;
      w.y += Math.sin(heading) * w.speed * 0.8 * dt;
      w.heading = heading;
    } else {
      heading = angleTo(w.x, w.y, p.x, p.y);
      w.heading = heading;
      w.x += Math.cos(heading) * w.speed * dt;
      w.y += Math.sin(heading) * w.speed * dt;
    }
    w.x = clamp(w.x, 30, WORLD_W - 30);
    w.y = clamp(w.y, 30, WORLD_H - 30);

    // Spike traps: a wolf that steps on one takes the hit and the trap is spent.
    for (const s of state.structures) {
      if (s.type !== 'trap') continue;
      if (dist(w.x, w.y, s.x, s.y) < 34) {
        w.hp -= 40;
        w.hurtT = 0.3;
        state.structures.splice(state.structures.indexOf(s), 1);
        setToast(state, 'A wolf stepped on your spike trap! -40.');
        if (w.hp <= 0) {
          state.inv.meat += 1; state.inv.hide += 1; state.stats.wolvesSlain += 1;
        }
        break;
      }
    }
    if (w.hp <= 0) continue;

    // The bite.
    if (dp < 38 && w.biteCd <= 0) {
      w.biteCd = WOLF_BITE_CD;
      p.hp = Math.max(0, p.hp - WOLF_BITE);
      p.hurtT = 0.4;
      setToast(state, 'A wolf bit you! -8 health.');
      if (p.hp <= 0) {
        state.screen = 'over';
        state.overReason = 'A wolf got you on night ' + (Math.floor(state.totalTime / CYCLE)) + '.';
      }
    }
  }
  // Drop the dead so the arrays stay short.
  state.wolves = state.wolves.filter((w) => w.hp > 0 || dist(w.x, w.y, p.x, p.y) < 400);
  state.deer = state.deer.filter((d) => d.hp > 0 || dist(d.x, d.y, p.x, p.y) < 400);
}

function spawnWolfNear(state, rng) {
  const p = state.player;
  const a = range(rng, 0, Math.PI * 2);
  const r = range(rng, 480, 620);
  const x = clamp(p.x + Math.cos(a) * r, 40, WORLD_W - 40);
  const y = clamp(p.y + Math.sin(a) * r, 40, WORLD_H - 40);
  state.wolves.push(makeWolf(state, rng, x, y));
  if (state.wolves.filter((w) => w.hp > 0).length === 1) {
    setToast(state, 'Howls in the dark. Wolves are hunting tonight.');
  }
}

// How many wolves are on screen right now (for the HUD's threat hint).
export function threatCount(state) {
  return state.wolves.filter((w) => w.hp > 0).length;
}
