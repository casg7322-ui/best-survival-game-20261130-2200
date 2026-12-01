// Input for WILDROOT: keyboard and mouse, read every frame into the same
// plain object the autopilot builds, so both play by the same rules.
// Nothing here runs at import time; attach it to a canvas once.

export const ACTION_CONFIRM = 'confirm';
export const ACTION_PAUSE = 'pause';

// Keys the game listens to, by KeyboardEvent.code.
const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export function createInput(canvas) {
  const keys = new Set();
  const input = {
    mx: 0, my: 0, sprint: false,
    gather: false, attack: false, interact: false,
    eat: false, bandage: false, craftId: null,
    aimX: 0, aimY: 0, mouseX: 0, mouseY: 0,
    confirm: false, pause: false, restart: false, mute: false,
    craftMenu: false, slot: -1,
  };
  let mouseDown = false;

  function readMove() {
    let x = 0;
    let y = 0;
    for (const code of keys) {
      const d = MOVE_KEYS[code];
      if (d) { x += d[0]; y += d[1]; }
    }
    input.mx = x;
    input.my = y;
    input.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    // Hold E to keep gathering; the step consumes it through its cooldown.
    input.gather = keys.has('KeyE');
  }

  function onKeyDown(e) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'KeyF') input.eat = true;
    if (e.code === 'KeyH') input.bandage = true;
    if (e.code === 'KeyQ') input.craftMenu = !input.craftMenu;
    if (e.code === 'KeyE') input.interact = true;
    if (e.code === 'KeyM') input.mute = true;
    if (e.code === 'KeyR') input.restart = true;
    if (e.code === 'Escape' || e.code === 'KeyP') input.pause = true;
    if (e.code === 'Enter' || e.code === 'Space') input.confirm = true;
    if (e.code >= 'Digit1' && e.code <= 'Digit5') input.slot = Number(e.code.slice(-1)) - 1;
    if (e.code === 'KeyC') input.craftId = 'campfire';
    readMove();
  }

  function onKeyUp(e) {
    keys.delete(e.code);
    readMove();
  }

  function trackMouse(e) {
    const rect = canvas.getBoundingClientRect();
    input.mouseX = e.clientX - rect.left;
    input.mouseY = e.clientY - rect.top;
    // Aim in screen space; main.js turns it into world space with the camera.
    input.aimX = input.mouseX;
    input.aimY = input.mouseY;
  }

  function onMouseDown(e) {
    trackMouse(e);
    mouseDown = true;
    input.attack = true;
    input.confirm = true;
  }

  function onMouseUp() {
    mouseDown = false;
  }

  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('mousemove', trackMouse);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.setAttribute('tabindex', '0');
  canvas.focus();

  // Clear the one-shot flags after the step reads them.
  input.consume = function consume() {
    input.interact = false;
    input.eat = false;
    input.bandage = false;
    input.craftId = null;
    input.confirm = false;
    input.pause = false;
    input.restart = false;
    input.mute = false;
    input.slot = -1;
    if (!mouseDown) input.attack = false;
  };

  input.isMouseDown = function isMouseDown() { return mouseDown; };
  return input;
}

// A blank input for the autopilot and the tests: same shape, all calm.
export function blankInput() {
  return {
    mx: 0, my: 0, sprint: false,
    gather: false, attack: false, interact: false,
    eat: false, bandage: false, craftId: null,
    aimX: 0, aimY: 0, mouseX: 0, mouseY: 0,
    confirm: false, pause: false, restart: false, mute: false,
    craftMenu: false, slot: -1,
  };
}
