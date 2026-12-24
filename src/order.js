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

// Split groups (given as heights, in reading order) into n columns, in order, minimising the tallest column.
// Returns arrays of indices, e.g. [[0, 1], [2]]. Plain layout maths: no CSS multi-column (Safari renders it unreliably).
export const splitColumns = (heights, n) => {
  const g = heights.length;
  n = Math.max(1, Math.min(n, g));
  if (n === 1) return [heights.map((_, i) => i)];
  const pre = [0];
  heights.forEach((h) => pre.push(pre[pre.length - 1] + h));
  const best = Array.from({ length: n + 1 }, () => Array(g + 1).fill(Infinity));
  const cut = Array.from({ length: n + 1 }, () => Array(g + 1).fill(0));
  best[0][0] = 0;
  for (let k = 1; k <= n; k += 1) {
    for (let j = k; j <= g; j += 1) {
      for (let i = k - 1; i < j; i += 1) {
        const v = Math.max(best[k - 1][i], pre[j] - pre[i]);
        if (v <= best[k][j]) { best[k][j] = v; cut[k][j] = i; } // ties: fill earlier columns first
      }
    }
  }
  const cols = [];
  let j = g;
  for (let k = n; k >= 1; k -= 1) {
    const i = cut[k][j];
    cols.unshift(Array.from({ length: j - i }, (_, x) => i + x));
    j = i;
  }
  return cols;
};
