// Follows games while they're being played, using ESPN's public pages.

const SCORES = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const CHANCES = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events";
const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE;

async function getJson(url) {
  const reply = await fetch(url, { cache: "no-store" });
  if (!reply.ok) throw new Error(`${url}: ${reply.status}`);
  return reply.json();
}

// Boils ESPN's scoreboard down to what we need: game id -> score and status.
export function readScores(page) {
  const games = new Map();
  for (const event of page.events) {
    const { competitors } = event.competitions[0];
    const score = (side) => Number(competitors.find((c) => c.homeAway === side).score) || 0;
    const { state, completed, shortDetail } = event.status.type;
    games.set(event.id, {
      status: completed ? "final" : state === "in" ? "live" : "waiting",
      home: score("home"), away: score("away"), clock: shortDetail,
    });
  }
  return games;
}

// Combines the saved odds with what has happened since they were saved.
export function liveView(data, seasons, scores, chances) {
  const results = new Map(), live = new Map(), finals = [];
  let tie = false;
  data.games.forEach((game, i) => {
    const now = scores.get(game.id);
    if (now?.status === "final") {
      if (now.home === now.away) tie = true;   // saved seasons have no ties
      else { results.set(i, now.home > now.away); finals.push(game); }
    } else if (now?.status === "live" && chances.has(game.id)) live.set(i, chances.get(game.id));
  });
  const playing = data.games.some((g) => scores.get(g.id)?.status === "live");
  const base = { ...data, results, live, tie, playing };
  if (!results.size && !live.size && !playing) return base;

  const count = seasons.odds(results, live);
  const record = [...data.record];
  const moves = finals.map((game) => {
    const { home, away } = scores.get(game.id);
    const [winner, loser] = home > away ? [game.home, game.away] : [game.away, game.home];
    if (winner === data.team) record[0]++;
    if (loser === data.team) record[1]++;
    const atStart = data.start.games.find((g) => g.id === game.id) ?? game;
    return { winner, loser, change: (winner === game.home ? atStart.ifHome : atStart.ifAway) - data.start.odds };
  }).filter((m) => Math.abs(m.change) >= 0.005 || m.winner === data.team || m.loser === data.team);

  return {
    ...base, record, odds: count.odds,
    soFar: [...data.soFar, ...moves].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)),
    games: data.games
      .map((game, i) => ({
        ...game, ...count.games[i],
        homeChance: live.get(i) ?? game.homeChance,
        now: scores.get(game.id)?.status === "live" ? scores.get(game.id) : null,
      }))
      .filter((_, i) => !results.has(i)),
  };
}

// When to look again: often during games, otherwise around the next kickoff.
export function nextLook(data, scores, now = Date.now()) {
  const open = data.games.filter((g) => scores.get(g.id)?.status !== "final");
  if (open.some((g) => scores.get(g.id)?.status === "live")) return 30 * SECOND;
  const kickoffs = open.filter((g) => g.date).map((g) => Date.parse(g.date));
  if (kickoffs.some((t) => t <= now && now - t < 6 * HOUR)) return MINUTE;   // about to start
  const next = Math.min(...kickoffs.filter((t) => t > now));
  return Math.min(Math.max(next - now, SECOND), HOUR);
}

export class LiveScores {
  constructor(data, onChange, onTrouble) {
    Object.assign(this, { data, onChange, onTrouble });
    this.scores = new Map();
    this.chances = new Map();
    this.pages = new Map();
    // Stop while the page is hidden, and catch up as soon as it's back.
    document.addEventListener("visibilitychange", () => {
      clearTimeout(this.timer);
      if (!document.hidden) this.look();
    });
  }

  // ESPN lists one win chance per play. We ask for the last one only, which
  // keeps each check tiny.
  async latestChance(id) {
    const page = (n) => getJson(`${CHANCES}/${id}/competitions/${id}/probabilities?limit=1&page=${n}`);
    const guess = this.pages.get(id) ?? 1;
    let reply = await page(guess);
    if (reply.pageCount !== guess && reply.pageCount) reply = await page(reply.pageCount);
    this.pages.set(id, reply.pageCount || 1);
    const chance = reply.items[0]?.homeWinPercentage;
    if (Number.isFinite(chance)) this.chances.set(id, Math.min(0.995, Math.max(0.005, chance)));
  }

  async look() {
    if (this.looking) return;
    this.looking = true;
    clearTimeout(this.timer);
    try {
      const week = this.data.throughWeek + 1;
      if (week > this.data.weeks) return;
      this.scores = readScores(await getJson(`${SCORES}?seasontype=2&week=${week}&dates=${this.data.season}`));
      const playing = this.data.games.filter((g) => this.scores.get(g.id)?.status === "live");
      await Promise.all(playing.map((g) => this.latestChance(g.id)));
      this.onChange(this.scores, this.chances);
    } catch (error) {
      console.warn(error);
      this.onTrouble();
    } finally {
      this.looking = false;
      if (!document.hidden) this.timer = setTimeout(() => this.look(), nextLook(this.data, this.scores));
    }
  }
}
