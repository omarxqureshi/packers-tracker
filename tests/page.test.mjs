// Checks on the page's geometry and wording. Run with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { findEdge, goldShape } from "../site/cut.js";
import * as words from "../site/words.js";

// Measures the drawn shape on its own, without using the page's area code.
function drawnShare(width, height, share) {
  const corners = goldShape(width, height, findEdge(width, height, share))
    .match(/-?[\d.]+px -?[\d.]+px/g).map((pair) => pair.split(" ").map(parseFloat));
  let twice = 0;
  corners.forEach(([x, y], i) => {
    const [x2, y2] = corners[(i + 1) % corners.length];
    twice += x * y2 - x2 * y;
  });
  return Math.abs(twice) / 2 / (width * height);
}

test("the gold area matches the odds, at any size", () => {
  for (const [w, h] of [[390, 670], [165, 168], [320, 540], [1440, 800]])
    for (const share of [0, 0.004, 0.062, 0.1712, 0.5, 0.83, 0.999, 1])
      assert.ok(Math.abs(drawnShare(w, h, share) - share) < 0.0005, `${share} at ${w}x${h}`);
});

const names = { GB: "Packers", CHI: "Bears", HOU: "Texans", DET: "Lions", SEA: "Seahawks", LAR: "Rams", NYG: "Giants", KC: "Chiefs", SF: "49ers" };
const game = (home, away, ifHome, ifAway, week = 16) => ({ home, away, ifHome, ifAway, week, homeChance: 0.6 });
const page = (extra) => ({ team: "GB", names, odds: 0.17, throughWeek: 15, games: [game("CHI", "GB", 0.06, 0.35)], history: [], ...extra });

test("headlines fit the situation", () => {
  const line = (odds, ifLose, ifWin) => words.headline(page({ odds, games: [game("CHI", "GB", ifLose, ifWin)] }));
  assert.equal(line(0.17, 0.06, 0.35), "Beat the Bears, or hope for a lot of help.");
  assert.equal(line(0.12, 0.002, 0.35), "Beat the Bears, or it’s all but over.");
  assert.equal(line(0.5, 0.3, 0.62), "Beat the Bears and the odds hit 62%.");
  assert.equal(line(0.8, 0.6, 0.98), "Beat the Bears and they’re all but in.");
  assert.equal(line(0.002, 0, 0.004), "It would take a miracle.");
  assert.equal(words.headline(page({ odds: 1, games: [] })), "They’re in.");
  assert.equal(words.headline(page({ odds: 0, games: [] })), "That’s the season.");
});

test("home and away games are read from the Packers' side", () => {
  const away = words.ourSide(game("CHI", "GB", 0.06, 0.35), "GB");
  assert.deepEqual([away.opponent, away.ifWin, away.ifLose, away.chance], ["CHI", 0.35, 0.06, 0.4]);
  const home = words.ourSide(game("GB", "HOU", 0.24, 0.04), "GB");
  assert.deepEqual([home.opponent, home.ifWin, home.ifLose, home.chance], ["HOU", 0.24, 0.04, 0.6]);
});

test("the reason for a change is the right one", () => {
  const since = (before, now, ...moves) => words.whatChanged(page({ odds: now, history: [
    { week: 14, odds: before }, { week: 15, odds: now, moves: moves.map(([winner, loser, change]) => ({ winner, loser, change })) }] }));
  assert.equal(since(0.187, 0.171, ["DET", "SEA", -0.02], ["GB", "HOU", 0.018]), "Down from 18.7% last week. The Packers won, but so did the Lions.");
  assert.equal(since(0.171, 0.35, ["GB", "CHI", 0.18], ["NYG", "DET", 0.01]), "Up from 17.1% last week, after beating the Bears.");
  assert.equal(since(0.171, 0.06, ["CHI", "GB", -0.11]), "Down from 17.1% last week, after losing to the Bears.");
  assert.equal(since(0.06, 0.09, ["CHI", "GB", -0.01], ["LAR", "SEA", 0.04]), "Up from 6.0% last week. The Packers lost, but so did the Seahawks.");
  assert.equal(since(0.1, 0.1), "No change from last week.");
  const midweek = page({ odds: 0.349, start: { odds: 0.171 }, history: [{ week: 14, odds: 0.187 }, { week: 15, odds: 0.171 }],
    soFar: [{ winner: "GB", loser: "CHI", change: 0.177 }] });
  assert.equal(words.whatChanged(midweek), "Up from 17.1% before this week’s games, after beating the Bears.");
});

test("the rooting guide keeps only games worth a point", () => {
  const { matter, rest } = words.rootingGuide(page({ games: [game("CHI", "GB", 0.06, 0.35), game("DET", "NYG", 0.167, 0.18),
    game("KC", "SF", 0.17, 0.172), game("SEA", "LAR", 0.2, 0.17, 17)] }));
  assert.deepEqual(matter.map((g) => [g.root, g.against]), [["NYG", "DET"]]);
  assert.equal(rest.length, 1);
});

test("games that barely matter are listed by kickoff", () => {
  const at = (home, away, swing, date) => ({ ...game(home, away, 0.17, 0.17 + swing), date });
  const { rest } = words.rootingGuide(page({ games: [at("KC", "SF", 0.008, "2026-12-27T21:25Z"), at("SEA", "LAR", 0.007, null),
    at("ATL", "TB", 0.006, "2026-12-27T18:00Z"), at("PHI", "HOU", 0.001, "2026-12-25T01:15Z")] }));
  assert.deepEqual(rest.map((g) => g.home), ["PHI", "ATL", "KC", "SEA"]);
});

test("tiny and huge chances aren't rounded to 0% or 100%", () => {
  assert.deepEqual([0, 1].map((s) => words.bigNumber(words.notCertain(s), 1)), ["<1", ">99"]);
  assert.equal(words.percent(0.002), "under 1%");
  assert.equal(words.percent(0.998), "over 99%");
  assert.equal(words.percent(0), "0%");
  assert.deepEqual([0, 0.001, 0.0624, 0.999, 1].map((s) => words.bigNumber(s, 0)), ["0", "<1", "6", ">99", "100"]);
  assert.deepEqual([0.0002, 0.1712, 0.9999].map((s) => words.bigNumber(s, 1)), ["<1", "17.1", ">99"]);
});

test("a game with no kickoff time says so", () => assert.equal(words.gameTime(null), "Time not set yet"));
