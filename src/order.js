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

export const HEAD = 1; // a group heading costs about one item row

// Lay groups out in n columns, in reading order. Whole groups are preferred; when that leaves the columns
// noticeably uneven (3+ rows), a group may continue into the next column (never leaving a lone item behind),
// unless allowSplit is false.
// `sizes` = items per group. Returns columns of slices: [{ g, from, to }], `to` exclusive.
// Plain layout maths, no CSS multi-column (Safari renders that unreliably).
export const layoutColumns = (sizes, n, allowSplit = true) => {
  const T = sizes.reduce((a, b) => a + b, 0);
  if (T === 0) return [[]];
  const gOf = [];
  const startOf = [];
  sizes.forEach((c, g) => { startOf.push(gOf.length); for (let k = 0; k < c; k += 1) gOf.push(g); });
  const height = (a, b) => (b - a) + HEAD * (gOf[b - 1] - gOf[a] + 1);
  const plan = (cuts) => {
    const m = cuts.length;
    const k = Math.max(1, Math.min(n, m - 1));
    const best = Array.from({ length: k + 1 }, () => Array(m).fill(Infinity));
    const prev = Array.from({ length: k + 1 }, () => Array(m).fill(0));
    best[0][0] = 0;
    for (let c = 1; c <= k; c += 1) {
      for (let j = c; j < m; j += 1) {
        for (let i = c - 1; i < j; i += 1) {
          const v = Math.max(best[c - 1][i], height(cuts[i], cuts[j]));
          if (v <= best[c][j]) { best[c][j] = v; prev[c][j] = i; } // ties: fill earlier columns first
        }
      }
    }
    const used = [m - 1];
    let j = m - 1;
    for (let c = k; c >= 1; c -= 1) { j = prev[c][j]; used.unshift(j); }
    return used.map((x) => cuts[x]);
  };
  const columns = (pos) => pos.slice(0, -1).map((a, s) => {
    const b = pos[s + 1];
    const col = [];
    for (let g = gOf[a]; g <= gOf[b - 1]; g += 1) {
      const from = Math.max(a, startOf[g]) - startOf[g];
      const to = Math.min(b, startOf[g] + sizes[g]) - startOf[g];
      if (to > from) col.push({ g, from, to });
    }
    return col;
  });
  const whole = [...new Set([...startOf, T])].sort((x, y) => x - y);
  const wholePos = plan(whole);
  const hs = wholePos.slice(0, -1).map((a, s) => height(a, wholePos[s + 1]));
  if (!allowSplit || hs.length < 2 || Math.max(...hs) - Math.min(...hs) < 3) return columns(wholePos);
  const inside = [];
  sizes.forEach((c, g) => { if (c >= 4) for (let k = 2; k <= c - 2; k += 1) inside.push(startOf[g] + k); });
  return columns(plan([...new Set([...whole, ...inside])].sort((x, y) => x - y)));
};

// "Beach" -> "Beach (copy)" -> "Beach (copy 2)": never stacks "(copy) (copy)" or reuses a name you already have.
export const copyName = (name, taken) => {
  const base = name.replace(/ \(copy(?: \d+)?\)$/, '');
  let next = `${base} (copy)`;
  for (let n = 2; taken.includes(next); n += 1) next = `${base} (copy ${n})`;
  return next;
};
