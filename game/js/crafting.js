// Crafting, eating and healing for WILDROOT: every recipe, its cost, and what
// it gives back. Costs are checked before anything is spent, so a failed craft
// never eats resources.
import { dist } from './rng.js';
import { nearestFire } from './world.js';

export const RECIPES = {
  campfire: {
    name: 'Campfire', cost: { wood: 5, stone: 3 },
    blurb: 'Light and warmth. Cook meat beside it.',
  },
  torch: {
    name: 'Torch', cost: { wood: 2, fiber: 1 },
    blurb: 'A hand-held light. Wolves keep their distance.',
  },
  spear: {
    name: 'Wooden Spear', cost: { wood: 3, stone: 2 },
    blurb: 'Long reach, heavy hits. Two throws of work for a wolf.',
  },
  shelter: {
    name: 'Shelter', cost: { wood: 8, fiber: 4 },
    blurb: 'Sleep through the night and wake healed.',
  },
  trap: {
    name: 'Spike Trap', cost: { wood: 4 },
    blurb: 'Hidden spikes. A wolf that steps on it regrets it.',
  },
  pyre: {
    name: 'Signal Pyre', cost: { wood: 10, stone: 5, fiber: 3 },
    blurb: 'Build it, light it on Day 3, and the rescue boat comes.',
  },
  cooked: {
    name: 'Cooked Meat', cost: { meat: 1 },
    needsFire: true, blurb: 'Roast raw meat at a campfire. +40 hunger.',
  },
  bandage: {
    name: 'Bandage', cost: { fiber: 2, berry: 1 },
    blurb: 'Wrap a wound. +25 health when used.',
  },
};

export function canAfford(state, recipeId) {
  const recipe = RECIPES[recipeId];
  if (!recipe) return false;
  for (const key of Object.keys(recipe.cost)) {
    if ((state.inv[key] || 0) < recipe.cost[key]) return false;
  }
  if (recipe.needsFire) {
    const near = nearestFire(state, state.player.x, state.player.y);
    if (!near || near.d > 160) return false;
  }
  if (recipeId === 'campfire' && state.structures.some((s) => s.type === 'campfire')) return false;
  if (recipeId === 'shelter' && state.structures.some((s) => s.type === 'shelter')) return false;
  if (recipeId === 'pyre' && state.structures.some((s) => s.type === 'pyre')) return false;
  if (recipeId === 'torch' && state.hasTorch) return false;
  if (recipeId === 'spear' && state.hasSpear) return false;
  return true;
}

function spend(state, recipe) {
  for (const key of Object.keys(recipe.cost)) state.inv[key] -= recipe.cost[key];
}

function placeStructure(state, type, x, y) {
  const s = { type, x, y, lit: type === 'campfire' };
  state.structures.push(s);
  return s;
}

// Craft a recipe. Returns a message for the toast line, or null when it cannot.
export function craft(state, recipeId) {
  const recipe = RECIPES[recipeId];
  if (!recipe) return null;
  if (!canAfford(state, recipeId)) {
    if (recipe.needsFire) {
      const near = nearestFire(state, state.player.x, state.player.y);
      if (!near || near.d > 160) return 'Need a lit campfire nearby to cook.';
    }
    return `Not enough for ${recipe.name}.`;
  }
  spend(state, recipe);
  const p = state.player;
  if (recipeId === 'campfire') placeStructure(state, 'campfire', p.x + 46, p.y + 30);
  else if (recipeId === 'shelter') placeStructure(state, 'shelter', p.x - 70, p.y + 44);
  else if (recipeId === 'trap') placeStructure(state, 'trap', p.x + 30, p.y - 52);
  else if (recipeId === 'pyre') placeStructure(state, 'pyre', p.x + 90, p.y - 20);
  else if (recipeId === 'torch') state.hasTorch = true;
  else if (recipeId === 'spear') state.hasSpear = true;
  else if (recipeId === 'cooked') { state.inv.cooked += 1; state.stats.mealsCooked += 1; }
  else if (recipeId === 'bandage') state.inv.bandage += 1;
  state.stats.crafted += 1;
  return `${recipe.name} ready.`;
}

// Eat the best food on hand: cooked meat first, then berries, then mushrooms.
export function eatFood(state) {
  const p = state.player;
  if (state.inv.cooked > 0) {
    state.inv.cooked -= 1;
    p.hunger = Math.min(100, p.hunger + 40);
    return 'Ate cooked meat. +40 hunger.';
  }
  if (state.inv.berry > 0) {
    state.inv.berry -= 1;
    p.hunger = Math.min(100, p.hunger + 15);
    return 'Ate berries. +15 hunger.';
  }
  if (state.inv.mushroom > 0) {
    state.inv.mushroom -= 1;
    p.hunger = Math.min(100, p.hunger + 10);
    return 'Ate a mushroom. +10 hunger.';
  }
  if (state.inv.meat > 0) {
    state.inv.meat -= 1;
    p.hunger = Math.min(100, p.hunger + 10);
    p.hp = Math.max(1, p.hp - 10);
    return 'Raw meat! +10 hunger, -10 health. Cook it next time.';
  }
  return 'Nothing to eat. Gather berries or hunt.';
}

export function useBandage(state) {
  if (state.inv.bandage <= 0) return 'No bandage. Craft one from fiber and berries.';
  if (state.player.hp >= 100) return 'Already at full health.';
  state.inv.bandage -= 1;
  state.player.hp = Math.min(100, state.player.hp + 25);
  return 'Bandaged. +25 health.';
}

// What the E key does where the player stands: gather, light, sleep, or nothing.
export function interactTarget(state) {
  const p = state.player;
  for (const s of state.structures) {
    const d = dist(p.x, p.y, s.x, s.y);
    if (s.type === 'pyre' && !s.lit && d < 90) return { kind: 'pyre', structure: s };
    if (s.type === 'shelter' && d < 110) return { kind: 'shelter', structure: s };
  }
  return null;
}
