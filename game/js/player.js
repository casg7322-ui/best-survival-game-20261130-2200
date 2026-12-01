// The player: movement, gathering, attacking, and the slow drains (hunger,
// warmth, stamina) that make the vale dangerous.
import { clamp, dist, angleTo } from './rng.js';
import { nearestNode, nearestFire, isNight, clampToWorld, CYCLE, DAY_LEN } from './world.js';
import { eatFood, useBandage, craft, interactTarget } from './crafting.js';

export const WALK_SPEED = 170;
export const SPRINT_SPEED = 255;
export const GATHER_RANGE = 64;
export const AXE_RANGE = 82;
export const SPEAR_RANGE = 108;
export const AXE_DAMAGE = 12;
export const SPEAR_DAMAGE = 34;

// One fixed step of the player. `input` is { mx, my, sprint, gather, attack,
// aimX, aimY, interact, eat, bandage, craftId, sleep } — browser input and the
// autopilot build the same shape, so both play by the same rules.
export function stepPlayer(state, input, dt) {
  const p = state.player;
  if (state.screen !== 'play') return;

  // --- movement ---
  let mx = input.mx || 0;
  let my = input.my || 0;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  p.moving = len > 0.05;
  const wantSprint = !!input.sprint && p.moving && p.stamina > 1;
  p.sprinting = wantSprint;
  const speed = wantSprint ? SPRINT_SPEED : WALK_SPEED;
  if (p.moving) {
    p.x += mx * speed * dt;
    p.y += my * speed * dt;
    const at = clampToWorld(p.x, p.y);
    p.x = at.x;
    p.y = at.y;
    p.facing = Math.atan2(my, mx);
  }
  if (wantSprint) p.stamina = Math.max(0, p.stamina - 22 * dt);
  else p.stamina = Math.min(100, p.stamina + 14 * dt);

  // --- aim: the mouse (or the autopilot's target) steers the swing ---
  if (input.aimX !== undefined && input.aimY !== undefined) {
    if (dist(p.x, p.y, input.aimX, input.aimY) > 12) {
      p.facing = angleTo(p.x, p.y, input.aimX, input.aimY);
    }
  }

  // --- timers ---
  if (p.attackCd > 0) p.attackCd -= dt;
  if (p.gatherCd > 0) p.gatherCd -= dt;
  if (p.swingT > 0) p.swingT -= dt;
  if (p.hurtT > 0) p.hurtT -= dt;

  // --- gather: hold E (or click a node) to work it ---
  if (input.gather && p.gatherCd <= 0) {
    gatherNearest(state);
  }

  // --- attack: click (or autopilot) swings the held weapon ---
  if (input.attack && p.attackCd <= 0) {
    swingWeapon(state);
  }

  // --- interact: light the pyre, sleep in the shelter ---
  if (input.interact) {
    interact(state);
  }

  // --- eat / bandage / craft / hotbar ---
  if (input.slot !== undefined && input.slot >= 0) state.selected = input.slot;
  if (input.eat) setToast(state, eatFood(state));
  if (input.bandage) setToast(state, useBandage(state));
  if (input.craftId) {
    const msg = craft(state, input.craftId);
    if (msg) setToast(state, msg);
  }

  // --- drains ---
  const night = isNight(state);
  p.hunger = Math.max(0, p.hunger - (p.sprinting ? 0.55 : 0.28) * dt);
  const near = nearestFire(state, p.x, p.y);
  if (night) {
    if (near && near.d < 220) p.warmth = Math.min(100, p.warmth + 4 * dt);
    else if (state.hasTorch) p.warmth = Math.max(0, p.warmth - 0.7 * dt);
    else p.warmth = Math.max(0, p.warmth - 1.6 * dt);
  } else {
    p.warmth = Math.min(100, p.warmth + 2 * dt);
  }
  // Shelter shade: standing by a shelter at night slows the cold a little more.
  if (night && near && near.d < 220) {
    // warm already handled above
  }
  if (p.warmth <= 0) p.hp = Math.max(0, p.hp - 2 * dt);
  if (p.hunger <= 0) p.hp = Math.max(0, p.hp - 3 * dt);

  if (state.toastT > 0) state.toastT -= dt;
  if (p.hp <= 0) {
    state.screen = 'over';
    state.overReason = p.hunger <= 0 ? 'Hunger took you on day ' + dayOf(state) + '.' : 'The vale was colder than you.';
  }
}

function dayOf(state) {
  return Math.floor(state.totalTime / CYCLE) + 1;
}

export function setToast(state, text) {
  if (!text) return;
  state.toast = text;
  state.toastT = 3.2;
}

function gatherNearest(state) {
  const p = state.player;
  const found = nearestNode(state, p.x, p.y, GATHER_RANGE);
  if (!found) return;
  p.gatherCd = 0.38;
  p.swingT = 0.3;
  p.swingKind = 'axe';
  const n = found.node;
  n.hits -= 1;
  const kind = found.kind;
  if (kind === 'tree') {
    state.inv.wood += 1; state.stats.wood += 1; state.stats.gathered += 1;
    if (n.hits <= 0) setToast(state, 'Chopped down a tree. +1 wood each swing.');
  } else if (kind === 'rock') {
    state.inv.stone += 1; state.stats.stone += 1; state.stats.gathered += 1;
    if (n.hits <= 0) setToast(state, 'Mined a rock. +1 stone each swing.');
  } else if (kind === 'bush') {
    state.inv.berry += 2; state.stats.berries += 2; state.stats.gathered += 1;
    setToast(state, 'Picked berries. +2 berries.');
  } else if (kind === 'mushroom') {
    state.inv.mushroom += 1; state.stats.gathered += 1;
    setToast(state, 'Picked a mushroom. +1 mushroom.');
  } else if (kind === 'grass') {
    state.inv.fiber += 1; state.stats.fiber += 1; state.stats.gathered += 1;
    if (n.hits <= 0) setToast(state, 'Pulled fiber from the grass.');
  }
}

function swingWeapon(state) {
  const p = state.player;
  const hasSpear = state.hasSpear && state.selected === 1;
  const range = hasSpear ? SPEAR_RANGE : AXE_RANGE;
  const damage = hasSpear ? SPEAR_DAMAGE : AXE_DAMAGE;
  p.attackCd = 0.45;
  p.swingT = 0.28;
  p.swingKind = hasSpear ? 'spear' : 'axe';
  let hitAnything = false;
  const tryHit = (list, onKill) => {
    for (const c of list) {
      if (c.hp <= 0) continue;
      const d = dist(p.x, p.y, c.x, c.y);
      if (d > range + 14) continue;
      const ang = Math.abs(normAngle(angleTo(p.x, p.y, c.x, c.y) - p.facing));
      if (ang > 1.2 && d > 30) continue;
      c.hp -= damage;
      c.hurtT = 0.25;
      hitAnything = true;
      if (c.hp <= 0) onKill(c);
    }
  };
  tryHit(state.wolves, (w) => {
    state.inv.meat += 1; state.inv.hide += 1; state.stats.wolvesSlain += 1;
    setToast(state, 'Wolf down! +1 meat, +1 hide.');
  });
  tryHit(state.deer, (d) => {
    state.inv.meat += 2; state.inv.hide += 1; state.stats.deerSlain += 1;
    setToast(state, 'Deer hunted. +2 meat, +1 hide.');
  });
  if (!hitAnything && hasSpear) {
    // A spear swing at nothing still reads; keep it quiet.
  }
}

function normAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function interact(state) {
  const p = state.player;
  const target = interactTarget(state);
  if (!target) return;
  if (target.kind === 'pyre') {
    const day = dayOf(state);
    if (day >= 3) {
      target.structure.lit = true;
      state.screen = 'win';
      state.elapsed = state.totalTime;
    } else {
      setToast(state, `The pyre is ready — but light it on Day 3 (now Day ${day}).`);
    }
    return;
  }
  if (target.kind === 'shelter') {
    if (!isNight(state)) {
      setToast(state, 'The shelter is for sleeping. Come back at night.');
      return;
    }
    // Sleep: skip to dawn, wake healed, pay some hunger.
    const tod = state.totalTime % CYCLE;
    const skip = CYCLE - tod;
    state.totalTime += skip;
    state.sleepFlash = 0.6;
    p.hp = Math.min(100, p.hp + 30);
    p.hunger = Math.max(5, p.hunger - 15);
    p.warmth = 100;
    setToast(state, 'You slept through the night. +30 health, dawn breaks.');
  }
}

// Hotbar slots the HUD draws, in order: axe, spear, torch, berry, cooked meat.
export function hotbarSlots(state) {
  return [
    { id: 'axe', name: 'Axe', count: null, owned: true },
    { id: 'spear', name: 'Spear', count: null, owned: state.hasSpear },
    { id: 'torch', name: 'Torch', count: null, owned: state.hasTorch },
    { id: 'berry', name: 'Berries', count: state.inv.berry, owned: state.inv.berry > 0 },
    { id: 'meat', name: 'Cooked', count: state.inv.cooked, owned: state.inv.cooked > 0 },
  ];
}
