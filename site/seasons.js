// Answers questions by counting the seasons our simulator already played out.
//
// Each saved season is a row of bits: three for the Packers' playoff seed
// (0 means they missed), then one per game, which is 1 when the home team won.

// Below this many matching seasons, the answer is only a rough estimate.
export const ROUGH = 1000;
// Never go below this many. See `matching`.
const FEWEST = 400;

export class Seasons {
  constructor(bits, wordsPerSeason, homeChances) {
    this.bits = bits;
    this.size = wordsPerSeason;
    this.count = bits.length / wordsPerSeason;
    this.homeChances = homeChances;
    this.all = Uint32Array.from({ length: this.count }, (_, i) => i);
  }

  static async load(url, wordsPerSeason, homeChances) {
    const reply = await fetch(url, { cache: "no-cache" });
    if (!reply.ok) throw new Error(`${url}: ${reply.status}`);
    const unzipped = reply.body.pipeThrough(new DecompressionStream("gzip"));
    const buffer = await new Response(unzipped).arrayBuffer();
    return new Seasons(new Uint32Array(buffer), wordsPerSeason, homeChances);
  }

  madeIt(season) { return (this.bits[season * this.size] & 7) !== 0; }

  homeWon(season, game) {
    const bit = game + 3;
    return (this.bits[season * this.size + (bit >> 5)] >>> (bit & 31) & 1) === 1;
  }

  // How much one game changes the odds, looking only at these seasons.
  swing(rows, game) {
    let home = 0, homeIn = 0, awayIn = 0;
    for (const s of rows) {
      const made = this.madeIt(s);
      if (this.homeWon(s, game)) { home++; if (made) homeIn++; }
      else if (made) awayIn++;
    }
    const away = rows.length - home;
    return home && away ? Math.abs(homeIn / home - awayIn / away) : 0;
  }

  // The seasons that match these results. `results` maps a game's position to
  // true when the home team won.
  //
  // With lots of results, almost no season matches them all. So if we run short,
  // we apply the results that change the odds most, and leave out the ones that
  // would leave too few seasons to count.
  matching(results) {
    const every = this.all.filter((s) => {
      for (const [game, home] of results) if (this.homeWon(s, game) !== home) return false;
      return true;
    });
    if (every.length >= ROUGH || !results.size) return { rows: every, skipped: 0 };

    let rows = this.all;
    let skipped = 0;
    const waiting = new Map(results);
    while (waiting.size) {
      let best, most = -1;
      for (const game of waiting.keys()) {
        const swing = this.swing(rows, game);
        if (swing > most) [best, most] = [game, swing];
      }
      const home = waiting.get(best);
      waiting.delete(best);
      const left = rows.filter((s) => this.homeWon(s, best) === home);
      if (left.length >= FEWEST) rows = left;
      else skipped++;
    }
    return { rows, skipped };
  }

  // The odds, given finished or picked results and live win chances.
  //
  // A live game makes some seasons more likely than when they were saved. If the
  // home team had a 40% chance and now has 80%, seasons where it wins count
  // double, and seasons where it loses count a third as much.
  odds(results = new Map(), live = new Map()) {
    const { rows, skipped } = this.matching(results);
    const games = this.homeChances.length;
    const scales = [...live].filter(([game]) => !results.has(game)).map(([game, now]) => {
      const before = this.homeChances[game];
      return [game, now / before, (1 - now) / (1 - before)];
    });
    let total = 0, squares = 0, made = 0;
    const home = new Float64Array(games), homeIn = new Float64Array(games);
    for (const s of rows) {
      let weight = 1;
      for (const [game, won, lost] of scales) weight *= this.homeWon(s, game) ? won : lost;
      const inPlayoffs = this.madeIt(s);
      total += weight;
      squares += weight * weight;
      if (inPlayoffs) made += weight;
      for (let g = 0; g < games; g++) {
        if (this.homeWon(s, g)) { home[g] += weight; if (inPlayoffs) homeIn[g] += weight; }
      }
    }
    const share = (part, whole) => (whole > 1e-9 ? Math.min(1, Math.max(0, part / whole)) : null);
    return {
      odds: share(made, total),
      // How many equally weighted seasons this is worth.
      sample: squares ? (total * total) / squares : 0,
      skipped,
      games: Array.from({ length: games }, (_, g) => ({
        ifHome: share(homeIn[g], home[g]),
        ifAway: share(made - homeIn[g], total - home[g]),
      })),
    };
  }
}
