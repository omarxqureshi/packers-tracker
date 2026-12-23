// Checks on the season counter and live odds. Run with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { Seasons } from "../site/seasons.js";
import { liveView, nextLook, readScores } from "../site/live.js";
import { headline, scoreLine, whatChanged } from "../site/words.js";

// 40,000 made-up seasons with three games. The Packers get in when they win
// game 0, or when they lose it and the home team wins game 1.
const chances = [0.4, 0.7, 0.5];
let roll = 1;
const random = () => (roll = (roll * 48271) % 2147483647) / 2147483647;
const bits = Uint32Array.from({ length: 40000 }, () => {
  const won = chances.map((p) => random() < p);
  const made = !won[0] || won[1];   // the Packers are away in game 0
  return (made ? 7 : 0) | won.reduce((sum, w, i) => sum | (w ? 8 << i : 0), 0);
});
const seasons = new Seasons(bits, 1, chances);
const near = (a, b, room = 0.01) => assert.ok(Math.abs(a - b) < room, `${a} should be near ${b}`);

test("plain odds, picks and live chances match the arithmetic", () => {
  near(seasons.odds().odds, 0.6 + 0.4 * 0.7);
  near(seasons.odds(new Map([[0, true]])).odds, 0.7);
  near(seasons.odds(new Map([[0, false]])).odds, 1);
  near(seasons.odds(new Map(), new Map([[0, 0.9]])).odds, 0.1 + 0.9 * 0.7);
  near(seasons.odds(new Map(), new Map([[0, 0.9], [1, 0.1]])).odds, 0.1 + 0.9 * 0.1);
  near(seasons.odds().games[0].ifHome, 0.7);
  near(seasons.odds().games[0].ifAway, 1);
});

test("a pick overrides a live chance for the same game", () => {
  near(seasons.odds(new Map([[0, true]]), new Map([[0, 0.05]])).odds, 0.7);
});

test("games past the first 29 are read from the next word", () => {
  const two = new Seasons(Uint32Array.from([7, 1 << 0, 0, 1 << 1]), 2, Array(31).fill(0.5));
  assert.deepEqual([two.homeWon(0, 29), two.homeWon(1, 29), two.homeWon(1, 30)], [true, false, true]);
});

const espn = (id, state, home, away, completed = state === "post") => ({
  id, status: { type: { state, completed, shortDetail: state === "in" ? "8:42 - 3rd" : "" } },
  competitions: [{ competitors: [{ homeAway: "home", score: String(home) }, { homeAway: "away", score: String(away) }] }],
});
const games = [
  { id: "a", home: "CHI", away: "GB", week: 16, date: "2026-12-25T18:00Z", homeChance: 0.4, ifHome: 0.7, ifAway: 1 },
  { id: "b", home: "SEA", away: "LAR", week: 16, date: "2026-12-26T01:15Z", homeChance: 0.7, ifHome: 1, ifAway: 0.6 },
  { id: "c", home: "DET", away: "NYG", week: 16, date: "2026-12-29T01:15Z", homeChance: 0.5, ifHome: 0.88, ifAway: 0.88 }];
const data = {
  team: "GB", season: 2026, weeks: 18, throughWeek: 15, record: [8, 6, 0], odds: 0.88, soFar: [], games,
  start: { week: 16, odds: 0.88, games }, history: [{ week: 15, odds: 0.88 }],
  names: { GB: "Packers", CHI: "Bears", SEA: "Seahawks", LAR: "Rams", DET: "Lions", NYG: "Giants" },
};
const view = (events, live = []) => liveView(data, seasons, readScores({ events }), new Map(live));

test("nothing changes before kickoff", () => {
  const v = view([espn("a", "pre", 0, 0)]);
  assert.equal(v.odds, 0.88);
  assert.equal(v.playing, false);
});

test("a live game moves the odds, the headline and the score", () => {
  const v = view([espn("a", "in", 14, 17)], [["a", 0.2]]);
  near(v.odds, 0.8 + 0.2 * 0.7);
  assert.equal(headline(v), "Hold on against the Bears.");
  assert.equal(headline(view([espn("a", "in", 7, 3)], [["a", 0.7]])), "They need a comeback against the Bears.");
  assert.equal(headline(view([espn("a", "in", 0, 0)], [["a", 0.7]])), "It’s tight against the Bears.");
  assert.equal(scoreLine(v.games[0], v), "Packers 17, Bears 14 (8:42 - 3rd)");
});

test("a finished game counts even if the saved odds are older", () => {
  const v = view([espn("a", "post", 14, 17), espn("b", "post", 10, 13)]);
  near(v.odds, 1);
  assert.deepEqual(v.record, [9, 6, 0]);
  assert.deepEqual(v.games.map((g) => g.id), ["c"]);
  assert.deepEqual(v.soFar.map((m) => m.winner), ["LAR", "GB"]);
  assert.equal(whatChanged(v), "Up from 88.0% before this week’s games, after beating the Bears.");
});

test("a tie waits for the next simulator run", () => {
  const v = view([espn("a", "post", 20, 20)]);
  assert.equal(v.tie, true);
  assert.equal(v.odds, 0.88);
});

test("it checks often during games and rarely otherwise", () => {
  const at = (time, events) => nextLook(data, readScores({ events }), Date.parse(time));
  assert.equal(at("2026-12-25T19:00Z", [espn("a", "in", 0, 0)]), 30_000);
  assert.equal(at("2026-12-25T18:01Z", [espn("a", "pre", 0, 0)]), 60_000);
  assert.equal(at("2026-12-25T17:50Z", []), 600_000);
  assert.equal(at("2026-12-23T12:00Z", []), 3_600_000);
});
