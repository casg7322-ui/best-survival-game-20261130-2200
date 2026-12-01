// The screenshot scenes behind ?shot=title|day|night|win. Each one plays the
// real game forward from a fresh world, steered by the autopilot, then poses
// the frame: the shot is what a real game looks like, and the same seed always
// gives the same frame.
import { createGame, isNight, dayNumber, timeOfDay, CYCLE, WIN_DAY, makeWolf, makeDeer } from './world.js';
import { autopilotInput, runAutopilot } from './autopilot.js';
import { SCREEN_TITLE, SCREEN_PLAY, SCREEN_WIN } from './render.js';
import { dist, clamp, range } from './rng.js';

const STEP = 1 / 30;

// Run the autopilot until `until(state)` is true, at most maxSteps steps.
function playUntil(state, stepGame, until, maxSteps) {
  return runAutopilot(state, stepGame, until, maxSteps);
}

// Make sure a deer is grazing near the player for the shot.
function ensureDeerNear(state, rng, maxD) {
  const p = state.player;
  const near = state.deer.some((d) => d.hp > 0 && dist(d.x, d.y, p.x, p.y) < maxD);
  if (near) return;
  state.deer.push(makeDeer(state, rng,
    clamp(p.x + 260, 60, 2540), clamp(p.y - 120, 60, 1740)));
}

// Make sure two wolves lurk at the edge of the campfire's light, one to each
// side of it, facing the player — so the night shot always shows the threat.
function ensureWolvesAtFire(state, rng) {
  const fire = state.structures.find((s) => s.type === 'campfire');
  if (!fire) return;
  const p = state.player;
  const spots = [
    { x: fire.x - 195, y: fire.y + 15 },
    { x: fire.x + 200, y: fire.y - 25 },
  ];
  for (const spot of spots) {
    const w = makeWolf(state, rng, clamp(spot.x, 40, 2560), clamp(spot.y, 40, 1760));
    w.heading = Math.atan2(p.y - w.y, p.x - w.x);
    state.wolves.push(w);
  }
}

// Put the player beside a tree, mid-swing, for the cover shot.
function poseChopping(state) {
  const p = state.player;
  let best = null;
  let bestD = Infinity;
  for (const t of state.trees) {
    if (t.hits <= 0) continue;
    const d = dist(p.x, p.y, t.x, t.y);
    if (d < bestD && d > 30) { bestD = d; best = t; }
  }
  if (!best) return;
  const a = Math.atan2(best.y - p.y, best.x - p.x);
  p.x = best.x - Math.cos(a) * 52;
  p.y = best.y - Math.sin(a) * 52;
  p.facing = a;
  p.swingT = 0.2;
  p.swingKind = 'axe';
}

// Set `state` to the named scene and return the screen to draw.
export function stageShot(name, state, stepGame) {
  const rng = state.rng;
  if (name === 'title') {
    state.totalTime = 42; // a bright morning over the vale
    state.screen = SCREEN_TITLE;
    state.structures.push({ type: 'campfire', x: state.player.x + 90, y: state.player.y + 60, lit: true });
    ensureDeerNear(state, rng, 500);
    return { screen: SCREEN_TITLE };
  }
  if (name === 'night') {
    state.screen = SCREEN_PLAY;
    playUntil(state, stepGame, (s) => timeOfDay(s) >= 104 || s.screen !== 'play', 6000);
    // Pose: night, standing by the campfire so its flame is in frame, torch
    // lit, hungry and cold, wolves at the edge of the light.
    const fire = state.structures.find((s) => s.type === 'campfire');
    if (fire) {
      state.player.x = fire.x + 70;
      state.player.y = fire.y + 95;
      state.player.facing = Math.atan2(fire.y - state.player.y, fire.x - state.player.x);
    }
    state.player.hunger = 42;
    state.player.warmth = 62;
    state.hasTorch = true;
    state.wolves = []; // a clean pair for the shot, at the fire's edge
    ensureWolvesAtFire(state, rng);
    state.toast = 'Howls in the dark. Wolves are hunting tonight.';
    state.toastT = 30;
    return { screen: SCREEN_PLAY };
  }
  if (name === 'win') {
    state.screen = SCREEN_PLAY;
    playUntil(state, stepGame, (s) => s.screen === 'win' || s.screen === 'over', 22000);
    if (state.screen === 'over') {
      // The bot lost this seed: fall back to a staged win so the shot still
      // shows the rescue panel over a real pyre scene.
      state.screen = SCREEN_WIN;
      state.overReason = '';
    }
    // Pose the lit pyre clear of the rescue panel, at the right of frame.
    const pyre = state.structures.find((s) => s.type === 'pyre');
    if (pyre) {
      pyre.lit = true;
      state.player.x = pyre.x - 430;
      state.player.y = pyre.y + 40;
      state.player.facing = 0;
    }
    state.toast = '';
    state.toastT = 0;
    return { screen: state.screen };
  }
  // Default: 'day' — the cover. Play into Day 2 with camp and shelter built.
  state.screen = SCREEN_PLAY;
  playUntil(state, stepGame,
    (s) => (dayNumber(s) >= 2 && s.structures.some((x) => x.type === 'shelter') && !isNight(s)) || s.screen !== 'play',
    12000);
  if (!state.structures.some((x) => x.type === 'shelter')) {
    state.structures.push({ type: 'shelter', x: state.player.x - 70, y: state.player.y + 44, lit: false });
  }
  if (!state.structures.some((x) => x.type === 'campfire')) {
    state.structures.push({ type: 'campfire', x: state.player.x + 46, y: state.player.y + 30, lit: true });
  }
  // Golden afternoon light on Day 2.
  state.totalTime = CYCLE + 58;
  state.player.hunger = 78;
  state.player.hp = 100;
  poseChopping(state);
  ensureDeerNear(state, rng, 420);
  state.toast = '';
  state.toastT = 0;
  return { screen: SCREEN_PLAY };
}

export function createShotState(name, seed) {
  return createGame(seed);
}
