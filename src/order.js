// Ordering rules for lists. Items sort by `t` within their group (a zone, or "Last out the door").
// Zones follow an explicit saved order (list.zones); any zone not saved yet falls back to first appearance.
export const GAP = 1000;
const MIN_GAP = 0.05; // floats lose precision after ~12 halvings of a 1 ms gap, so renumber before that

export const zoneName = (i) => i.zone || 'Anywhere';
export const groupOf = (i) => (i.pin ? 'pin' : `z:${zoneName(i)}`);

export const zoneOrder = (saved, items) => {
  const present = [...new Set(items.filter((i) => !i.pin).map(zoneName))];
  const known = (saved || []).filter((z) => present.includes(z));
  return [...known, ...present.filter((z) => !known.includes(z))];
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
