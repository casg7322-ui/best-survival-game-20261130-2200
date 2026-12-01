// WILDROOT — boot and the one loop. The game moves between four screens:
// title, play, win and game over.
//
// ?seed=N fixes the vale. ?shot=title|day|night|win (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
//
// The step function is pure game logic (no DOM), so Node can import it and
// prove the game is winnable; the browser boot below only runs where there is
// a document.
import { createGame, dayNumber, isNight, timeOfDay, CYCLE, WIN_DAY, VIEW_W, VIEW_H } from './world.js';
import { createRng } from './rng.js';
import { stepPlayer, setToast } from './player.js';
import { stepCreatures } from './creatures.js';
import { createInput, blankInput } from './input.js';
import { createRenderer, cameraFor, SCREEN_TITLE, SCREEN_PLAY, SCREEN_WIN, SCREEN_OVER } from './render.js';
import { stageShot } from './shots.js';
import { playSound, toggleMute } from './sound.js';

export { createGame } from './world.js';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;

// One fixed step of the whole game. `sfx` is an optional sound callback
// (name) => void; Node passes none.
export function stepGame(state, input, dt, sfx) {
  if (state.screen !== SCREEN_PLAY) return;
  const prevHp = state.player.hp;
  const prevToast = state.toast;
  const prevScreen = state.screen;
  const prevDay = dayNumber(state);

  state.totalTime += dt;
  state.elapsed = state.totalTime;
  if (state.sleepFlash > 0) state.sleepFlash = Math.max(0, state.sleepFlash - dt);

  stepPlayer(state, input, dt);
  if (state.screen !== SCREEN_PLAY) {
    if (sfx) {
      if (state.screen === SCREEN_WIN) sfx('win');
      else if (state.screen === SCREEN_OVER) sfx('lose');
    }
    return;
  }
  stepCreatures(state, state.rng, dt);

  // Dawn breaks: announce the new day.
  const day = dayNumber(state);
  if (day !== prevDay && state.screen === SCREEN_PLAY) {
    setToast(state, day >= WIN_DAY
      ? `Day ${day} — light the signal pyre!`
      : `Day ${day} — the sun rises over the vale.`);
    if (sfx) sfx('dawn');
  }
  if (sfx) {
    if (state.player.hp < prevHp) sfx('hurt');
    else if (state.toast !== prevToast && state.toast) {
      if (state.toast.includes('Chopped') || state.toast.includes('Mined') || state.toast.includes('Pulled')) sfx('chop');
      else if (state.toast.includes('Picked') || state.toast.includes('Wolf down') || state.toast.includes('Deer hunted')) sfx('pickup');
      else if (state.toast.includes('ready')) sfx('craft');
      else if (state.toast.includes('Ate')) sfx('eat');
      else if (state.toast.includes('bit')) sfx('bite');
      else if (state.toast.includes('Howls')) sfx('wolf');
    }
  }
  if (state.screen !== prevScreen && state.screen === SCREEN_WIN && sfx) sfx('win');
}

// ---- browser boot (skipped under Node) ----
if (typeof document !== 'undefined') {
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
  const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

  const canvas = document.getElementById('game');
  const status = document.getElementById('status');
  const state = createGame(seed);
  const renderer = createRenderer(canvas);
  const input = createInput(canvas);
  const ui = { craftMenuOpen: false, paused: false };
  const sfx = (name) => playSound(name);

  // Fit the 1280x720 canvas into the window, keeping its shape.
  function fitCanvas() {
    const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
    canvas.style.width = Math.floor(VIEW_W * scale) + 'px';
    canvas.style.height = Math.floor(VIEW_H * scale) + 'px';
  }
  window.addEventListener('resize', fitCanvas);
  fitCanvas();

  function screenToView(mx, my) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (mx / rect.width) * VIEW_W,
      y: (my / rect.height) * VIEW_H,
    };
  }

  function announce() {
    if (!status) return;
    const p = state.player;
    status.textContent = `Day ${dayNumber(state)}, ${isNight(state) ? 'night' : 'day'}. `
      + `Health ${Math.round(p.hp)}, hunger ${Math.round(p.hunger)}, warmth ${Math.round(p.warmth)}. `
      + `Wood ${state.inv.wood}, stone ${state.inv.stone}, fiber ${state.inv.fiber}.`;
  }

  if (shot) {
    // A staged scene: play it forward, paint it, and say it is ready.
    stageShot(shot, state, stepGame);
    renderer.draw(state, ui);
    renderer.draw(state, ui);
    window.__shotReady = true;
    window.__game = state;
  } else {
    let last = performance.now();
    let acc = 0;
    function frame(now) {
      requestAnimationFrame(frame);
      let dt = (now - last) / 1000;
      last = now;
      if (dt > MAX_FRAME) dt = MAX_FRAME;

      // Aim: mouse in screen space -> world space, through the camera.
      const cam = cameraFor(state);
      const aim = screenToView(input.mouseX, input.mouseY);
      input.aimX = cam.x + aim.x;
      input.aimY = cam.y + aim.y;

      if (input.mute) toggleMute();
      if (input.pause && state.screen === SCREEN_PLAY) ui.paused = !ui.paused;
      if (input.restart && (state.screen === SCREEN_WIN || state.screen === SCREEN_OVER)) {
        const fresh = createGame(Math.floor(Math.random() * 4294967296));
        Object.assign(state, fresh);
        ui.craftMenuOpen = false;
      }
      if (input.craftMenu && state.screen === SCREEN_PLAY) ui.craftMenuOpen = !ui.craftMenuOpen;

      // Craft menu clicks: a click on a row crafts that recipe.
      if (ui.craftMenuOpen && input.confirm && state.screen === SCREEN_PLAY) {
        const at = screenToView(input.mouseX, input.mouseY);
        const ids = ['campfire', 'torch', 'spear', 'shelter', 'trap', 'pyre', 'cooked', 'bandage'];
        const menuY = (VIEW_H - 430) / 2 + 62;
        const row = Math.floor((at.y - menuY) / 46);
        if (row >= 0 && row < ids.length) input.craftId = ids[row];
      }
      // Title click starts the game.
      if (state.screen === SCREEN_TITLE && input.confirm) {
        state.screen = SCREEN_PLAY;
        playSound('click');
        setToast(state, 'Gather wood and stone — build a campfire before dark.');
      }

      if (!ui.paused) {
        acc += dt;
        while (acc >= STEP) {
          stepGame(state, input, STEP, sfx);
          acc -= STEP;
        }
      }
      input.consume();
      renderer.draw(state, ui);
      if (ui.paused && state.screen === SCREEN_PLAY) {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'rgba(10, 16, 8, 0.55)';
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        ctx.fillStyle = '#f7ead0';
        ctx.font = 'bold 44px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2);
        ctx.font = '18px Verdana, sans-serif';
        ctx.fillText('Press Esc to keep playing', VIEW_W / 2, VIEW_H / 2 + 40);
        ctx.textAlign = 'left';
      }
      announce();
    }
    requestAnimationFrame(frame);
    window.__game = state;
  }
}
