// Ordering rules for lists. Items sort by `t` within their group (a location, a category, or "Last out the door").
// Groups follow an explicit saved order (list.zones for locations, list.categories for categories);
// any group not saved yet falls back to first appearance.
export const GAP = 1000;
const MIN_GAP = 0.05; // floats lose precision after ~12 halvings of a 1 ms gap, so renumber before that

// Items keep their location in `zone` (older lists) and their category in `category`.
export const BLANK = { zone: 'Anywhere', category: 'Uncategorized' };
export const groupName = (i, mode = 'zone') => (mode === 'category' ? i.category : i.zone) || BLANK[mode];
export const groupOf = (i, mode = 'zone') => (i.pin ? 'pin' : `g:${groupName(i, mode)}`);

export const groupOrder = (saved, items, mode = 'zone') => {
  const present = [...new Set(items.filter((i) => !i.pin).map((i) => groupName(i, mode)))];
  const known = (saved || []).filter((g) => present.includes(g));
  return [...known, ...present.filter((g) => !known.includes(g))];
};

// New sort key between two neighbours, or { renumber: true } when there is no room left between them.
export const placeT = (prev, next) => {
  if (prev && next) {
    const gap = next.t - prev.t;
    return gap > MIN_GAP * 2 ? { t: prev.t + gap / 2 } : { renumber: true };
  }
  if (prev) return { t: prev.t + GAP };
  if (next) return { t: next.t - GAP };
  return { t: Date.now() };
};

export const renumber = (ordered, base = Date.now()) => Object.fromEntries(ordered.map((x, k) => [x.id, base + k * GAP]));

// Chips: the attribute the list is NOT grouped by. Pinned items sit outside both groupings, so they show both.
export const metaTags = (i, mode = 'zone') => {
  const loc = i.zone ? [['Location', i.zone]] : [];
  const cat = i.category ? [['Category', i.category]] : [];
  if (i.pin) return [...loc, ...cat];
  return mode === 'category' ? loc : cat;
};
