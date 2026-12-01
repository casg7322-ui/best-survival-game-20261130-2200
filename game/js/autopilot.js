// The autopilot for WILDROOT: a deterministic bot that plays the real game
// through the same input the keyboard builds, so a full run proves the game
// can be won. It gathers, crafts, hunts, cooks, survives the nights by the
// fire, and lights the pyre on Day 3. No cheats: it only moves, gathers,
// attacks, eats and crafts.
import { dist, angleTo, clamp } from './rng.js';
import { nearestNode, nearestFire, isNight, dayNumber, timeOfDay, DAY_LEN, CYCLE, WIN_DAY } from './world.js';
import { canAfford } from './crafting.js';
import { blankInput } from './input.js';

const STEP = 1 / 30;

// What the bot wants, in order. Each tick it picks the highest goal it has
// not finished and steers toward it.
export function autopilotInput(state) {
  const input = blankInput();
  const p = state.player;
  if (state.screen !== 'play') return input;
  const night = isNight(state);
  const day = dayNumber(state);
  const fire = nearestFire(state, p.x, p.y);
  const fireD = fire ? fire.d : Infinity;

  // --- danger first: a wolf in range gets the spear ---
  const wolf = nearestCreature(state.wolves, p.x, p.y, 130);
  if (wolf) {
    input.slot = state.hasSpear ? 1 : 0;
    input.aimX = wolf.x;
    input.aimY = wolf.y;
    if (dist(p.x, p.y, wolf.x, wolf.y) < 100) input.attack = true;
    else moveToward(input, state, wolf.x, wolf.y, true);
    return input;
  }
  // A deer in range while we still need meat gets hunted.
  const deer = state.inv.meat + state.inv.cooked < 2
    ? nearestCreature(state.deer, p.x, p.y, 420)
    : null;
  if (deer && !night) {
    input.slot = state.hasSpear ? 1 : 0;
    input.aimX = deer.x;
    input.aimY = deer.y;
    if (dist(p.x, p.y, deer.x, deer.y) < 95) input.attack = true;
    else moveToward(input, state, deer.x, deer.y, true);
    return input;
  }

  // --- night: stay by the fire, cook and eat ---
  if (night) {
    if (fire && fireD > 90) {
      moveToward(input, state, fire.fire.x, fire.fire.y, false);
      return input;
    }
    if (fire && state.inv.meat > 0 && state.inv.cooked < 3 && canAfford(state, 'cooked')) {
      input.craftId = 'cooked';
      return input;
    }
    if (p.hunger < 70) {
      input.eat = true;
      return input;
    }
    if (p.hp < 60 && state.inv.bandage > 0) {
      input.bandage = true;
      return input;
    }
    if (p.hp < 70 && canAfford(state, 'bandage')) {
      input.craftId = 'bandage';
      return input;
    }
    // Idle by the fire: face the dark, wait for dawn.
    input.aimX = p.x + Math.cos(p.facing) * 50;
    input.aimY = p.y + Math.sin(p.facing) * 50;
    return input;
  }

  // --- day 3: build the pyre and light it ---
  if (day >= WIN_DAY) {
    const pyre = state.structures.find((s) => s.type === 'pyre');
    if (!pyre) {
      if (canAfford(state, 'pyre')) {
        input.craftId = 'pyre';
        return input;
      }
      return gatherFor(input, state, { wood: 10, stone: 5, fiber: 3 });
    }
    moveToward(input, state, pyre.x, pyre.y, false);
    if (dist(p.x, p.y, pyre.x, pyre.y) < 80) input.interact = true;
    return input;
  }

  // --- day: build what is missing, then stock up ---
  if (!fire) {
    if (canAfford(state, 'campfire')) {
      input.craftId = 'campfire';
      return input;
    }
    return gatherFor(input, state, { wood: 5, stone: 3 });
  }
  if (!state.hasTorch) {
    if (canAfford(state, 'torch')) {
      input.craftId = 'torch';
      return input;
    }
    return gatherFor(input, state, { wood: 2, fiber: 1 });
  }
  if (!state.hasSpear) {
    if (canAfford(state, 'spear')) {
      input.craftId = 'spear';
      return input;
    }
    return gatherFor(input, state, { wood: 3, stone: 2 });
  }
  // Shelter on day 2, a trap too if the wood is there.
  if (day >= 2 && !state.structures.some((s) => s.type === 'shelter')) {
    if (canAfford(state, 'shelter')) {
      input.craftId = 'shelter';
      return input;
    }
    return gatherFor(input, state, { wood: 8, fiber: 4 });
  }
  if (day >= 2 && !state.structures.some((s) => s.type === 'trap') && state.inv.wood >= 4) {
    input.craftId = 'trap';
    return input;
  }
  // Cook what we hunted, eat when peckish, keep the pantry full.
  if (fireD < 160 && state.inv.meat > 0 && state.inv.cooked < 2 && canAfford(state, 'cooked')) {
    input.craftId = 'cooked';
    return input;
  }
  if (p.hunger < 55) {
    input.eat = true;
    return input;
  }
  // Stockpile for the pyre while the sun is up.
  if (state.inv.wood < 12 || state.inv.stone < 6 || state.inv.fiber < 5 || state.inv.berry < 4) {
    return gatherFor(input, state, { wood: 12, stone: 6, fiber: 5, berry: 4 });
  }
  // Nothing urgent: stay near camp, pick berries.
  const bush = nearestNodeOfKind(state, 'bush', p.x, p.y, 500);
  if (bush) {
    moveToward(input, state, bush.node.x, bush.node.y, false);
    if (dist(p.x, p.y, bush.node.x, bush.node.y) < 60) input.gather = true;
    return input;
  }
  return input;
}

function nearestCreature(list, x, y, maxD) {
  let best = null;
  let bestD = maxD;
  for (const c of list) {
    if (c.hp <= 0) continue;
    const d = dist(x, y, c.x, c.y);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

function nearestNodeOfKind(state, kind, x, y, maxD) {
  const lists = { tree: state.trees, rock: state.rocks, bush: state.bushes, mushroom: state.mushrooms, grass: state.grass };
  const list = lists[kind] || [];
  let best = null;
  let bestD = maxD;
  for (const n of list) {
    if (n.hits <= 0) continue;
    const d = dist(x, y, n.x, n.y);
    if (d < bestD) { bestD = d; best = { node: n, d }; }
  }
  return best;
}

// Steer toward a point. Sprint when the trip is long and stamina allows.
function moveToward(input, state, tx, ty, sprint) {
  const p = state.player;
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 8) return;
  input.mx = dx / d;
  input.my = dy / d;
  input.sprint = sprint && d > 120 && p.stamina > 20;
  input.aimX = tx;
  input.aimY = ty;
}

// Gather whatever of `needs` is still short, nearest first.
function gatherFor(input, state, needs) {
  const p = state.player;
  const want = [];
  if ((state.inv.wood || 0) < (needs.wood || 0)) want.push('tree');
  if ((state.inv.stone || 0) < (needs.stone || 0)) want.push('rock');
  if ((state.inv.fiber || 0) < (needs.fiber || 0)) want.push('grass');
  if ((state.inv.berry || 0) < (needs.berry || 0)) want.push('bush');
  if ((state.inv.mushroom || 0) < (needs.mushroom || 0)) want.push('mushroom');
  if (want.length === 0) return input;
  let best = null;
  let bestD = Infinity;
  for (const kind of want) {
    const found = nearestNodeOfKind(state, kind, p.x, p.y, 3000);
    if (found && found.d < bestD) { bestD = found.d; best = found; }
  }
  if (!best) return input;
  moveToward(input, state, best.node.x, best.node.y, true);
  if (best.d < 58) {
    input.gather = true;
    input.mx = 0;
    input.my = 0;
    input.aimX = best.node.x;
    input.aimY = best.node.y;
  }
  return input;
}

// Run the autopilot forward in fixed steps until `until(state)` is true or
// the step budget runs out. Returns the steps taken. Pure simulation: used by
// the shots and by the Node verification harness.
export function runAutopilot(state, stepGame, until, maxSteps) {
  let steps = 0;
  while (steps < maxSteps && !until(state)) {
    stepGame(state, autopilotInput(state), STEP);
    steps += 1;
  }
  return steps;
}
