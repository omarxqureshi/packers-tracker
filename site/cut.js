// The geometry behind The Cut: where to draw the slanted edge so that the gold
// part covers exactly the right share of the box.

// How steep the edge is: it rises this many pixels for each pixel across.
export const SLOPE = 0.364; // about 20 degrees

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

// The top of the gold area, left to right. `start` is the edge's height at x = 0,
// measured down from the top of the box.
function edge(width, height, start) {
  return [0, width, (start - height) / SLOPE, start / SLOPE]
    .filter((x) => x >= 0 && x <= width)
    .sort((a, b) => a - b)
    .map((x) => [x, clamp(start - SLOPE * x, 0, height)]);
}

function goldShare(width, height, start) {
  const points = edge(width, height, start);
  let area = 0;
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    area += (x2 - x1) * (height - (y1 + y2) / 2);
  }
  return area / (width * height);
}

// Find the edge for a share between 0 and 1. It guesses the middle, checks
// whether that is too much or too little gold, and halves the range each time.
export function findEdge(width, height, share) {
  let high = 0;
  let low = height + SLOPE * width;
  for (let i = 0; i < 40; i++) {
    const middle = (high + low) / 2;
    if (goldShare(width, height, middle) > share) high = middle;
    else low = middle;
  }
  return low;
}

export const heightAt = (start, x) => start - SLOPE * x;

export function goldShape(width, height, start) {
  const corners = [...edge(width, height, start), [width, height], [0, height]];
  return `polygon(${corners.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(", ")})`;
}
