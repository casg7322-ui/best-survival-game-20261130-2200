// Rendering for WILDROOT: one canvas, chunky wood-and-leaf art, the same style
// for the world and the HUD. All drawing happens here; the game logic never
// touches a pixel.
import { dist, clamp } from './rng.js';
import { WORLD_W, WORLD_H, VIEW_W, VIEW_H, timeOfDay, isNight, dayNumber, sunHeight, isRaining, DAY_LEN, CYCLE, WIN_DAY } from './world.js';
import { RECIPES } from './crafting.js';
import { hotbarSlots } from './player.js';
import { threatCount } from './creatures.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_WIN = 'win';
export const SCREEN_OVER = 'over';

const PANEL = '#5d3f24';
const PANEL_DARK = '#3d2a18';
const PANEL_LIGHT = '#8a6136';
const CREAM = '#f7ead0';
const LEAF = '#7da05c';

// Camera: follows the player, clamped to the vale.
export function cameraFor(state) {
  const p = state.player;
  return {
    x: clamp(p.x - VIEW_W / 2, 0, WORLD_W - VIEW_W),
    y: clamp(p.y - VIEW_H / 2, 0, WORLD_H - VIEW_H),
  };
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const light = document.createElement('canvas');
  light.width = VIEW_W;
  light.height = VIEW_H;
  const lctx = light.getContext('2d');

  function draw(state, ui) {
    const cam = cameraFor(state);
    const night = isNight(state);
    const sun = sunHeight(state);
    const tod = timeOfDay(state);

    // --- ground ---
    ctx.fillStyle = '#79a05b';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    for (const patch of state.groundPatches) {
      ctx.fillStyle = patch.shade;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.ellipse(patch.x, patch.y, patch.rx, patch.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawPond(state);
    // --- y-sorted world: plants, structures, creatures, player ---
    const drawables = [];
    for (const t of state.trees) if (t.hits > 0) drawables.push({ y: t.y, f: () => drawTree(t, state) });
    for (const r of state.rocks) if (r.hits > 0) drawables.push({ y: r.y, f: () => drawRock(r) });
    for (const b of state.bushes) if (b.hits > 0) drawables.push({ y: b.y, f: () => drawBush(b) });
    for (const m of state.mushrooms) if (m.hits > 0) drawables.push({ y: m.y, f: () => drawMushroom(m) });
    for (const g of state.grass) if (g.hits > 0) drawables.push({ y: g.y, f: () => drawGrassTuft(g) });
    for (const fl of state.flowers) drawables.push({ y: fl.y, f: () => drawFlower(fl) });
    for (const s of state.structures) drawables.push({ y: s.y, f: () => drawStructure(s, state) });
    for (const d of state.deer) if (d.hp > 0) drawables.push({ y: d.y, f: () => drawDeer(d) });
    for (const w of state.wolves) if (w.hp > 0) drawables.push({ y: w.y, f: () => drawWolf(w, state) });
    drawables.push({ y: state.player.y, f: () => drawPlayer(state) });
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.f();
    ctx.restore();

    // --- sky tint: gold at noon, orange at dusk, cold at night ---
    if (!night) {
      const warmth = 1 - sun; // 0 at noon, 1 at dawn/dusk
      if (warmth > 0.25) {
        ctx.fillStyle = `rgba(255, 150, 60, ${(warmth - 0.25) * 0.22})`;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      }
      // Dawn fog, thin and low.
      if (tod < 12) {
        ctx.fillStyle = `rgba(240, 240, 235, ${(12 - tod) / 12 * 0.16})`;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      }
    }

    // --- night: darkness with holes of light ---
    if (night) {
      const dark = 0.62 + (1 - sun) * 0.1;
      lctx.clearRect(0, 0, VIEW_W, VIEW_H);
      lctx.fillStyle = `rgba(8, 14, 44, ${dark})`;
      lctx.fillRect(0, 0, VIEW_W, VIEW_H);
      lctx.globalCompositeOperation = 'destination-out';
      punchLight(lctx, state.player.x - cam.x, state.player.y - cam.y, state.hasTorch ? 190 : 120);
      for (const s of state.structures) {
        if (s.type === 'campfire' && s.lit) punchLight(lctx, s.x - cam.x, s.y - cam.y, 260);
        if (s.type === 'pyre' && s.lit) punchLight(lctx, s.x - cam.x, s.y - cam.y, 320);
      }
      lctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(light, 0, 0);
      drawFireflies(state, cam);
    }

    // --- rain ---
    if (isRaining(state)) drawRain(state, cam);

    // --- HUD and screens ---
    if (state.screen === SCREEN_PLAY) {
      drawHud(state, ui);
      if (ui.craftMenuOpen) drawCraftMenu(state, ui);
    } else if (state.screen === SCREEN_TITLE) {
      drawTitle(state, ui);
    } else if (state.screen === SCREEN_WIN) {
      drawHud(state, ui);
      drawWin(state);
    } else if (state.screen === SCREEN_OVER) {
      drawHud(state, ui);
      drawOver(state);
    }
    if (state.sleepFlash > 0) {
      ctx.fillStyle = `rgba(255, 250, 230, ${Math.min(0.7, state.sleepFlash)})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  function punchLight(c, x, y, r) {
    const g = c.createRadialGradient(x, y, 10, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.98)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  function drawPond(state) {
    const p = state.pond;
    ctx.fillStyle = '#5fa8c9';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7cc0dc';
    ctx.beginPath();
    ctx.ellipse(p.x - 30, p.y - 18, p.rx * 0.62, p.ry * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4a8fb0';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Reeds at the edge.
    ctx.strokeStyle = '#4e7a3a';
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i += 1) {
      const a = -0.4 + i * 0.35;
      const x = p.x + Math.cos(a) * p.rx * 0.96;
      const y = p.y + Math.sin(a) * p.ry * 0.96;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 4, y - 26);
      ctx.stroke();
    }
  }

  function drawTree(t, state) {
    const sway = Math.sin(state.totalTime * 0.9 + t.sway) * 2;
    if (t.kind === 'pine') {
      ctx.fillStyle = '#6b4a2f';
      ctx.fillRect(t.x - 4 * t.size, t.y - 6, 8 * t.size, 22);
      ctx.fillStyle = '#2f6b34';
      for (let i = 0; i < 3; i += 1) {
        const w = (56 - i * 14) * t.size;
        const y = t.y - 14 - i * 26 * t.size;
        ctx.beginPath();
        ctx.moveTo(t.x + sway * (i + 1) * 0.4 - w / 2, y);
        ctx.lineTo(t.x + sway * (i + 1) * 0.4, y - 34 * t.size);
        ctx.lineTo(t.x + sway * (i + 1) * 0.4 + w / 2, y);
        ctx.closePath();
        ctx.fill();
      }
      // Chop marks when the tree has been worked.
      if (t.hits < t.maxHits) {
        ctx.fillStyle = '#f7ead0';
        ctx.fillRect(t.x - 8, t.y - 8, 4, 8);
        ctx.fillRect(t.x + 2, t.y - 4, 4, 8);
      }
    } else {
      ctx.fillStyle = '#6b4a2f';
      ctx.fillRect(t.x - 5 * t.size, t.y - 10, 10 * t.size, 30);
      ctx.fillStyle = '#4d8a3f';
      ctx.beginPath();
      ctx.arc(t.x + sway, t.y - 34 * t.size, 34 * t.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5da24e';
      ctx.beginPath();
      ctx.arc(t.x - 20 * t.size + sway, t.y - 18 * t.size, 20 * t.size, 0, Math.PI * 2);
      ctx.arc(t.x + 22 * t.size + sway, t.y - 20 * t.size, 18 * t.size, 0, Math.PI * 2);
      ctx.fill();
      if (t.hits < t.maxHits) {
        ctx.fillStyle = '#f7ead0';
        ctx.fillRect(t.x - 8, t.y - 8, 4, 8);
        ctx.fillRect(t.x + 2, t.y - 4, 4, 8);
      }
    }
  }

  function drawRock(r) {
    ctx.fillStyle = '#8d8d94';
    ctx.beginPath();
    ctx.moveTo(r.x - 22 * r.size, r.y + 8);
    ctx.lineTo(r.x - 12 * r.size, r.y - 16 * r.size);
    ctx.lineTo(r.x + 10 * r.size, r.y - 20 * r.size);
    ctx.lineTo(r.x + 24 * r.size, r.y + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a9a9b0';
    ctx.beginPath();
    ctx.moveTo(r.x - 12 * r.size, r.y - 16 * r.size);
    ctx.lineTo(r.x + 10 * r.size, r.y - 20 * r.size);
    ctx.lineTo(r.x + 2 * r.size, r.y - 2);
    ctx.closePath();
    ctx.fill();
  }

  function drawBush(b) {
    ctx.fillStyle = '#3f7a33';
    ctx.beginPath();
    ctx.arc(b.x, b.y - 8 * b.size, 24 * b.size, 0, Math.PI * 2);
    ctx.arc(b.x - 16 * b.size, b.y + 2, 16 * b.size, 0, Math.PI * 2);
    ctx.arc(b.x + 16 * b.size, b.y + 2, 16 * b.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d94f5c';
    const spots = [[-10, -14], [6, -18], [14, -6], [-2, -4], [0, -22]];
    for (const [dx, dy] of spots) {
      ctx.beginPath();
      ctx.arc(b.x + dx * b.size, b.y + dy * b.size, 4.5 * b.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawMushroom(m) {
    ctx.fillStyle = '#f7ead0';
    ctx.fillRect(m.x - 3 * m.size, m.y - 10 * m.size, 6 * m.size, 12 * m.size);
    ctx.fillStyle = '#d94f5c';
    ctx.beginPath();
    ctx.arc(m.x, m.y - 10 * m.size, 12 * m.size, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#f7ead0';
    ctx.beginPath();
    ctx.arc(m.x - 5 * m.size, m.y - 16 * m.size, 2.4, 0, Math.PI * 2);
    ctx.arc(m.x + 4 * m.size, m.y - 13 * m.size, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawGrassTuft(g) {
    ctx.strokeStyle = g.hue === 0 ? '#5d8f43' : g.hue === 1 ? '#7fae56' : '#4e7a3a';
    ctx.lineWidth = 2.5;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(g.x + i * 5 * g.size, g.y);
      ctx.quadraticCurveTo(g.x + i * 7 * g.size, g.y - 10 * g.size, g.x + i * 9 * g.size, g.y - 16 * g.size);
      ctx.stroke();
    }
  }

  function drawFlower(fl) {
    ctx.fillStyle = fl.color;
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(fl.x + Math.cos(a) * 4 * fl.size, fl.y + Math.sin(a) * 4 * fl.size, 3 * fl.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f2d06b';
    ctx.beginPath();
    ctx.arc(fl.x, fl.y, 3 * fl.size, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawStructure(s, state) {
    if (s.type === 'campfire') {
      ctx.fillStyle = '#8d8d94';
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(s.x + Math.cos(a) * 20, s.y + Math.sin(a) * 8, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#6b4a2f';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s.x - 14, s.y + 4);
      ctx.lineTo(s.x + 14, s.y - 4);
      ctx.moveTo(s.x + 14, s.y + 4);
      ctx.lineTo(s.x - 14, s.y - 4);
      ctx.stroke();
      if (s.lit) drawFlame(s.x, s.y - 8, 1, state.totalTime);
    } else if (s.type === 'shelter') {
      ctx.fillStyle = '#8a6136';
      ctx.beginPath();
      ctx.moveTo(s.x - 46, s.y + 18);
      ctx.lineTo(s.x, s.y - 52);
      ctx.lineTo(s.x + 46, s.y + 18);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6b4a2f';
      ctx.beginPath();
      ctx.moveTo(s.x - 46, s.y + 18);
      ctx.lineTo(s.x, s.y - 52);
      ctx.lineTo(s.x - 30, s.y + 18);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#3d2a18';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s.x - 46, s.y + 18);
      ctx.lineTo(s.x, s.y - 52);
      ctx.lineTo(s.x + 46, s.y + 18);
      ctx.stroke();
      // A bedroll inside.
      ctx.fillStyle = '#7a9a5a';
      ctx.fillRect(s.x - 18, s.y + 8, 36, 8);
    } else if (s.type === 'trap') {
      ctx.fillStyle = '#5d3f24';
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, 26, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d8c9a3';
      for (let i = -2; i <= 2; i += 1) {
        ctx.beginPath();
        ctx.moveTo(s.x + i * 9 - 4, s.y + 6);
        ctx.lineTo(s.x + i * 9, s.y - 14);
        ctx.lineTo(s.x + i * 9 + 4, s.y + 6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (s.type === 'pyre') {
      ctx.strokeStyle = '#6b4a2f';
      ctx.lineWidth = 7;
      for (let i = -2; i <= 2; i += 1) {
        ctx.beginPath();
        ctx.moveTo(s.x - 22, s.y + 10 - i * 7);
        ctx.lineTo(s.x + 22, s.y - 6 - i * 7);
        ctx.stroke();
      }
      ctx.strokeStyle = '#8a6136';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s.x - 18, s.y - 34);
      ctx.lineTo(s.x + 18, s.y - 34);
      ctx.stroke();
      if (s.lit) {
        drawFlame(s.x, s.y - 40, 1.6, state.totalTime);
        // Smoke rising to the sky — the signal itself.
        ctx.fillStyle = 'rgba(230, 230, 225, 0.5)';
        for (let i = 0; i < 4; i += 1) {
          const ph = (state.totalTime * 0.5 + i * 0.25) % 1;
          ctx.beginPath();
          ctx.arc(s.x + Math.sin(i * 2.1) * 14 * ph, s.y - 70 - ph * 120, 12 + ph * 22, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = CREAM;
        ctx.font = 'bold 15px Verdana, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SIGNAL PYRE — light on Day 3', s.x, s.y - 52);
      }
    }
  }

  function drawFlame(x, y, scale, t) {
    const flick = Math.sin(t * 11) * 3 + Math.sin(t * 23) * 2;
    ctx.fillStyle = '#e86a1e';
    ctx.beginPath();
    ctx.moveTo(x - 13 * scale, y + 8);
    ctx.quadraticCurveTo(x - 12 * scale, y - 16 * scale, x + flick * 0.4, y - 30 * scale + flick);
    ctx.quadraticCurveTo(x + 12 * scale, y - 16 * scale, x + 13 * scale, y + 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath();
    ctx.moveTo(x - 7 * scale, y + 6);
    ctx.quadraticCurveTo(x - 6 * scale, y - 8 * scale, x + flick * 0.3, y - 18 * scale + flick * 0.5);
    ctx.quadraticCurveTo(x + 6 * scale, y - 8 * scale, x + 7 * scale, y + 6);
    ctx.closePath();
    ctx.fill();
  }

  function drawPlayer(state) {
    const p = state.player;
    const bob = p.moving ? Math.sin(state.totalTime * 11) * 2 : 0;
    const hurt = p.hurtT > 0;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 16, 18, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    // Legs.
    ctx.strokeStyle = '#4a3520';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(p.x - 6, p.y + 2);
    ctx.lineTo(p.x - 8, p.y + 14 + bob);
    ctx.moveTo(p.x + 6, p.y + 2);
    ctx.lineTo(p.x + 8, p.y + 14 - bob);
    ctx.stroke();
    // Body: green tunic.
    ctx.fillStyle = hurt ? '#c94f4f' : '#5d7a3a';
    ctx.beginPath();
    ctx.arc(p.x, p.y - 6, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(p.x - 14, p.y - 8, 28, 16);
    // Head + hat.
    ctx.fillStyle = '#e8b98a';
    ctx.beginPath();
    ctx.arc(p.x, p.y - 24, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8a6136';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - 30, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(p.x - 9, p.y - 40, 18, 11);
    // The held tool, swung by facing and swing animation.
    const swing = p.swingT > 0 ? Math.sin((0.28 - p.swingT) / 0.28 * Math.PI) * 1.1 : 0;
    const armAngle = p.facing + (p.swingT > 0 ? -0.9 + swing : -0.25);
    const toolX = p.x + Math.cos(armAngle) * 22;
    const toolY = p.y - 6 + Math.sin(armAngle) * 22;
    ctx.save();
    ctx.translate(toolX, toolY);
    ctx.rotate(armAngle + Math.PI / 2);
    if (p.swingKind === 'spear' && state.hasSpear) {
      ctx.strokeStyle = '#8a6136';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 16);
      ctx.lineTo(0, -22);
      ctx.stroke();
      ctx.fillStyle = '#c9c9cf';
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(-5, -20);
      ctx.lineTo(5, -20);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.strokeStyle = '#6b4a2f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(0, -12);
      ctx.stroke();
      ctx.fillStyle = '#9aa0a8';
      ctx.beginPath();
      ctx.moveTo(-2, -12);
      ctx.lineTo(12, -8);
      ctx.lineTo(12, 2);
      ctx.lineTo(-2, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Torch glow in hand.
    if (state.hasTorch) {
      ctx.fillStyle = '#f2c14e';
      ctx.beginPath();
      ctx.arc(p.x + 16, p.y - 18, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawDeer(d) {
    const bob = Math.sin(d.bob) * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.ellipse(d.x, d.y + 12, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9a6b43';
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    const hx = d.x + Math.cos(d.heading) * 22;
    const hy = d.y + Math.sin(d.heading) * 8 - 8 + bob * 0.3;
    ctx.beginPath();
    ctx.arc(hx, hy, 8, 0, Math.PI * 2);
    ctx.fill();
    // Antlers.
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(hx - 4, hy - 6);
    ctx.lineTo(hx - 10, hy - 16);
    ctx.moveTo(hx + 4, hy - 6);
    ctx.lineTo(hx + 10, hy - 16);
    ctx.stroke();
    // Legs.
    ctx.strokeStyle = '#7a5230';
    ctx.lineWidth = 3;
    for (const [dx, dy] of [[-12, 6], [-6, 8], [8, 8], [14, 6]]) {
      ctx.beginPath();
      ctx.moveTo(d.x + dx, d.y + 4);
      ctx.lineTo(d.x + dx, d.y + 14 + bob * (dx > 0 ? 1 : -1) * 0.4);
      ctx.stroke();
    }
    if (d.hp < d.maxHp) drawMiniBar(d.x, d.y - 26, d.hp / d.maxHp);
  }

  function drawWolf(w, state) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(w.x, w.y + 12, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6f7076';
    ctx.beginPath();
    ctx.ellipse(w.x, w.y, 24, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    const hx = w.x + Math.cos(w.heading) * 24;
    const hy = w.y + Math.sin(w.heading) * 6 - 6;
    ctx.beginPath();
    ctx.arc(hx, hy, 9, 0, Math.PI * 2);
    ctx.fill();
    // Ears + snout.
    ctx.fillStyle = '#5a5b60';
    ctx.beginPath();
    ctx.moveTo(hx - 6, hy - 6);
    ctx.lineTo(hx - 9, hy - 15);
    ctx.lineTo(hx - 2, hy - 8);
    ctx.moveTo(hx + 6, hy - 6);
    ctx.lineTo(hx + 9, hy - 15);
    ctx.lineTo(hx + 2, hy - 8);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx + Math.cos(w.heading) * 8, hy + 2);
    ctx.lineTo(hx + Math.cos(w.heading) * 16, hy + 4);
    ctx.lineTo(hx + Math.cos(w.heading) * 8, hy + 7);
    ctx.closePath();
    ctx.fill();
    // Glowing eyes — the threat reads even in the dark.
    ctx.fillStyle = 'rgba(255, 210, 62, 0.35)';
    ctx.beginPath();
    ctx.arc(hx - 3, hy - 2, 7, 0, Math.PI * 2);
    ctx.arc(hx + 3, hy - 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.arc(hx - 3, hy - 2, 2, 0, Math.PI * 2);
    ctx.arc(hx + 3, hy - 2, 2, 0, Math.PI * 2);
    ctx.fill();
    // Tail.
    ctx.strokeStyle = '#5a5b60';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(w.x - Math.cos(w.heading) * 22, w.y);
    ctx.lineTo(w.x - Math.cos(w.heading) * 32, w.y - 8);
    ctx.stroke();
    if (w.hp < w.maxHp) drawMiniBar(w.x, w.y - 26, w.hp / w.maxHp);
  }

  function drawMiniBar(x, y, frac) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x - 16, y, 32, 6);
    ctx.fillStyle = frac > 0.5 ? '#7dc24e' : '#e05c4a';
    ctx.fillRect(x - 15, y + 1, 30 * Math.max(0, frac), 4);
  }

  function drawFireflies(state, cam) {
    ctx.fillStyle = '#d8f26a';
    for (const f of state.fireflies) {
      const sx = f.x - cam.x;
      const sy = f.y - cam.y;
      if (sx < -10 || sx > VIEW_W + 10 || sy < -10 || sy > VIEW_H + 10) continue;
      const glow = 0.35 + 0.65 * Math.abs(Math.sin(state.totalTime * f.speed + f.phase));
      ctx.globalAlpha = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawRain(state, cam) {
    ctx.strokeStyle = 'rgba(200, 220, 240, 0.4)';
    ctx.lineWidth = 2;
    const seedBase = Math.floor(state.totalTime * 24);
    for (let i = 0; i < 90; i += 1) {
      const x = ((i * 137 + seedBase * 31) % (VIEW_W + 40)) - 20;
      const y = ((i * 89 + seedBase * 57) % (VIEW_H + 40)) - 20;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 6, y + 18);
      ctx.stroke();
    }
  }

  // ---- HUD: wood panels, cream text, chunky bars ----
  function panel(x, y, w, h) {
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = PANEL_LIGHT;
    ctx.fillRect(x, y, w, 4);
    ctx.strokeStyle = PANEL_DARK;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  }

  function bar(x, y, w, h, frac, color, label, icon) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x + 2, y + 2, (w - 4) * clamp(frac, 0, 1), h - 4);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 13px Verdana, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon + ' ' + label, x + 8, y + h / 2 + 0.5);
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(frac * 100)), x + w - 8, y + h / 2 + 0.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  function drawHud(state, ui) {
    const p = state.player;
    const night = isNight(state);
    const day = dayNumber(state);
    // Top-left: vitals.
    panel(16, 14, 268, 108);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 15px Verdana, sans-serif';
    ctx.fillText('WILDROOT', 28, 38);
    bar(28, 48, 244, 18, p.hp / 100, '#d94f4f', 'Health', '♥');
    bar(28, 70, 244, 18, p.hunger / 100, '#e8912e', 'Hunger', '◐');
    bar(28, 92, 244, 18, p.warmth / 100, '#4a90d9', 'Warmth', '♦');
    // Top-center: day + sun/moon dial.
    panel(VIEW_W / 2 - 130, 14, 260, 66);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 17px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`DAY ${day} / ${WIN_DAY} — ${night ? 'NIGHT' : 'DAY'}`, VIEW_W / 2, 38);
    const tod = timeOfDay(state);
    const frac = tod / CYCLE;
    ctx.strokeStyle = '#3d2a18';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(VIEW_W / 2, 64, 20, Math.PI, 0);
    ctx.stroke();
    const ang = Math.PI + frac * Math.PI;
    const ox = VIEW_W / 2 + Math.cos(ang) * 20;
    const oy = 64 + Math.sin(ang) * 20;
    ctx.fillStyle = night ? '#f2ead8' : '#f2c14e';
    ctx.beginPath();
    ctx.arc(ox, oy, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'left';
    // Top-right: objective.
    const obj = objectiveText(state);
    panel(VIEW_W - 316, 14, 300, 54);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 13px Verdana, sans-serif';
    ctx.fillText('OBJECTIVE', VIEW_W - 304, 34);
    ctx.font = '13px Verdana, sans-serif';
    ctx.fillText(obj, VIEW_W - 304, 54);
    // Threat banner when wolves are near.
    const threats = threatCount(state);
    if (threats > 0) {
      ctx.fillStyle = '#a32e2e';
      ctx.fillRect(VIEW_W / 2 - 110, 76, 220, 28);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 14px Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`⚠ ${threats} WOLF${threats > 1 ? 'VES' : ''} NEARBY ⚠`, VIEW_W / 2, 95);
      ctx.textAlign = 'left';
    }
    // Bottom: hotbar.
    const slots = hotbarSlots(state);
    const bw = 64;
    const gap = 8;
    const total = slots.length * bw + (slots.length - 1) * gap;
    let hx = (VIEW_W - total) / 2;
    const hy = VIEW_H - 78;
    for (let i = 0; i < slots.length; i += 1) {
      const s = slots[i];
      ctx.fillStyle = i === state.selected ? '#8a6136' : PANEL;
      ctx.fillRect(hx, hy, bw, 62);
      ctx.strokeStyle = i === state.selected ? '#f2c14e' : PANEL_DARK;
      ctx.lineWidth = i === state.selected ? 4 : 3;
      ctx.strokeRect(hx + 1.5, hy + 1.5, bw - 3, 59);
      if (!s.owned) {
        ctx.globalAlpha = 0.35;
      }
      ctx.fillStyle = CREAM;
      ctx.font = 'bold 12px Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), hx + bw / 2, hy + 16);
      ctx.font = '22px Verdana, sans-serif';
      ctx.fillText(slotIcon(s.id), hx + bw / 2, hy + 42);
      if (s.count !== null && s.count !== undefined) {
        ctx.font = 'bold 13px Verdana, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('×' + s.count, hx + bw - 6, hy + 56);
      }
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
      hx += bw + gap;
    }
    // Bottom-left: resources + controls.
    panel(16, VIEW_H - 108, 292, 92);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 13px Verdana, sans-serif';
    ctx.fillText(`🪵 ${state.inv.wood}   🪨 ${state.inv.stone}   🌿 ${state.inv.fiber}`, 28, VIEW_H - 82);
    ctx.font = '13px Verdana, sans-serif';
    ctx.fillText(`🍓 ${state.inv.berry}  🍄 ${state.inv.mushroom}  🍖 ${state.inv.meat}  🥩 ${state.inv.cooked}`, 28, VIEW_H - 60);
    ctx.fillText(`🐾 ${state.inv.hide} hide   🩹 ${state.inv.bandage}`, 28, VIEW_H - 38);
    ctx.fillStyle = 'rgba(247,234,208,0.75)';
    ctx.font = '12px Verdana, sans-serif';
    ctx.fillText('WASD move · E gather · Click attack', 28, VIEW_H - 20);
    // Toast.
    if (state.toastT > 0 && state.toast) {
      ctx.font = 'bold 15px Verdana, sans-serif';
      const w = ctx.measureText(state.toast).width + 28;
      panel(VIEW_W / 2 - w / 2, VIEW_H - 140, w, 34);
      ctx.fillStyle = CREAM;
      ctx.textAlign = 'center';
      ctx.fillText(state.toast, VIEW_W / 2, VIEW_H - 117);
      ctx.textAlign = 'left';
    }
  }

  function slotIcon(id) {
    if (id === 'axe') return '🪓';
    if (id === 'spear') return '🔱';
    if (id === 'torch') return '🔥';
    if (id === 'berry') return '🍓';
    if (id === 'meat') return '🥩';
    return '?';
  }

  function objectiveText(state) {
    const day = dayNumber(state);
    const hasFire = state.structures.some((s) => s.type === 'campfire');
    const hasPyre = state.structures.some((s) => s.type === 'pyre');
    if (!hasFire) return 'Gather wood + stone, build a campfire (Q)';
    if (!state.hasSpear) return 'Craft a spear, hunt a deer for meat';
    if (!hasPyre) return `Survive to Day ${WIN_DAY}, then build the signal pyre`;
    if (day < WIN_DAY) return `Pyre ready — light it on Day ${WIN_DAY}`;
    return 'Light the pyre! (E) — rescue is here';
  }

  function drawCraftMenu(state, ui) {
    ctx.fillStyle = 'rgba(10, 16, 8, 0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const w = 560;
    const h = 430;
    const x = (VIEW_W - w) / 2;
    const y = (VIEW_H - h) / 2;
    panel(x, y, w, h);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 22px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CRAFT — press Q to close', VIEW_W / 2, y + 38);
    ctx.textAlign = 'left';
    const ids = ['campfire', 'torch', 'spear', 'shelter', 'trap', 'pyre', 'cooked', 'bandage'];
    let ry = y + 62;
    for (const id of ids) {
      const r = RECIPES[id];
      const afford = canAffordLocal(state, id);
      const cost = Object.entries(r.cost).map(([k, v]) => `${v} ${k}`).join(' + ');
      ctx.fillStyle = afford ? '#7dc24e' : '#8a7a68';
      ctx.fillRect(x + 20, ry, 14, 14);
      ctx.fillStyle = CREAM;
      ctx.font = 'bold 16px Verdana, sans-serif';
      ctx.fillText(r.name, x + 44, ry + 13);
      ctx.font = '13px Verdana, sans-serif';
      ctx.fillStyle = afford ? CREAM : '#b8a88f';
      ctx.fillText(cost + '  —  ' + r.blurb, x + 44, ry + 32);
      ry += 46;
    }
    ctx.fillStyle = 'rgba(247,234,208,0.75)';
    ctx.font = '13px Verdana, sans-serif';
    ctx.fillText('Click a recipe, or press C for campfire. Cooked meat needs a campfire nearby.', x + 20, y + h - 16);
  }

  function canAffordLocal(state, id) {
    const r = RECIPES[id];
    for (const k of Object.keys(r.cost)) if ((state.inv[k] || 0) < r.cost[k]) return false;
    if (id === 'campfire' && state.structures.some((s) => s.type === 'campfire')) return false;
    if (id === 'shelter' && state.structures.some((s) => s.type === 'shelter')) return false;
    if (id === 'pyre' && state.structures.some((s) => s.type === 'pyre')) return false;
    if (id === 'torch' && state.hasTorch) return false;
    if (id === 'spear' && state.hasSpear) return false;
    return true;
  }

  function drawTitle(state, ui) {
    ctx.fillStyle = 'rgba(12, 20, 10, 0.45)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Title block.
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f2c14e';
    ctx.font = 'bold 92px Georgia, serif';
    ctx.fillText('WILDROOT', VIEW_W / 2, 250);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 26px Verdana, sans-serif';
    ctx.fillText('Survive three days in the vale. Light the pyre. Go home.', VIEW_W / 2, 296);
    ctx.font = '17px Verdana, sans-serif';
    ctx.fillStyle = 'rgba(247,234,208,0.9)';
    ctx.fillText('Chop · Mine · Hunt · Craft · Cook · Outlast the wolves', VIEW_W / 2, 332);
    // Start button.
    const bw = 300;
    const bh = 58;
    const bx = VIEW_W / 2 - bw / 2;
    const by = 380;
    ctx.fillStyle = '#7a4a1e';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#f2c14e';
    ctx.lineWidth = 3;
    ctx.strokeRect(bx + 1.5, by + 1.5, bw - 3, bh - 3);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px Verdana, sans-serif';
    ctx.fillText('▶  CLICK TO BEGIN', VIEW_W / 2, by + 38);
    ctx.font = '15px Verdana, sans-serif';
    ctx.fillStyle = 'rgba(247,234,208,0.9)';
    ctx.fillText('WASD move · Mouse aim · E gather / interact · Click attack', VIEW_W / 2, 480);
    ctx.fillText('Q craft · F eat · H bandage · Shift sprint · M mute', VIEW_W / 2, 506);
    ctx.fillText('A complete survival game — day and night, hunger and warmth,', VIEW_W / 2, 556);
    ctx.fillText('gathering, crafting, deer to hunt, wolves to fear.', VIEW_W / 2, 580);
    ctx.textAlign = 'left';
  }

  function drawWin(state) {
    ctx.fillStyle = 'rgba(10, 20, 10, 0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const w = 620;
    const h = 380;
    const x = (VIEW_W - w) / 2;
    const y = (VIEW_H - h) / 2;
    panel(x, y, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f2c14e';
    ctx.font = 'bold 54px Georgia, serif';
    ctx.fillText('RESCUED', VIEW_W / 2, y + 78);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 22px Verdana, sans-serif';
    ctx.fillText(`Survived ${WIN_DAY} days in the vale`, VIEW_W / 2, y + 118);
    ctx.font = '16px Verdana, sans-serif';
    const s = state.stats;
    const lines = [
      `Wood gathered: ${s.wood} · Stone: ${s.stone} · Fiber: ${s.fiber}`,
      `Deer hunted: ${s.deerSlain} · Wolves slain: ${s.wolvesSlain}`,
      `Meals cooked: ${s.mealsCooked} · Things crafted: ${s.crafted}`,
      `Health left: ${Math.round(state.player.hp)} · Hunger left: ${Math.round(state.player.hunger)}`,
    ];
    let ly = y + 160;
    for (const line of lines) {
      ctx.fillText(line, VIEW_W / 2, ly);
      ly += 30;
    }
    ctx.fillStyle = 'rgba(247,234,208,0.85)';
    ctx.font = '15px Verdana, sans-serif';
    ctx.fillText('The smoke brought the boat. You go home. — Press R to play again', VIEW_W / 2, y + h - 28);
    ctx.textAlign = 'left';
  }

  function drawOver(state) {
    ctx.fillStyle = 'rgba(20, 8, 8, 0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const w = 620;
    const h = 300;
    const x = (VIEW_W - w) / 2;
    const y = (VIEW_H - h) / 2;
    panel(x, y, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e05c4a';
    ctx.font = 'bold 48px Georgia, serif';
    ctx.fillText('THE VALE CLAIMS YOU', VIEW_W / 2, y + 76);
    ctx.fillStyle = CREAM;
    ctx.font = '18px Verdana, sans-serif';
    ctx.fillText(state.overReason || 'You did not survive.', VIEW_W / 2, y + 118);
    ctx.font = '16px Verdana, sans-serif';
    ctx.fillText(`You lasted ${Math.floor(state.totalTime / 60)} minutes in the wild, Day ${dayNumber(state)}.`, VIEW_W / 2, y + 152);
    ctx.fillText(`Gathered ${state.stats.gathered} things · slew ${state.stats.wolvesSlain} wolves.`, VIEW_W / 2, y + 182);
    ctx.fillStyle = 'rgba(247,234,208,0.85)';
    ctx.font = '15px Verdana, sans-serif';
    ctx.fillText('Press R to try again — the vale is always there.', VIEW_W / 2, y + h - 28);
    ctx.textAlign = 'left';
  }

  return { draw };
}
