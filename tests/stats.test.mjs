// Checks on the wording of the stats and history. Run with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import * as words from "../site/words.js";

test("ranks read properly", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 32].map(words.ordinal),
    ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "32nd"]);
  assert.equal(words.rankText({ rank: 2, tied: true }), "Tied 2nd");
});

test("career notes fit the numbers", () => {
  const note = (value, best, kind = "total", extra = {}) => words.careerNote({ value, best, kind, ...extra });
  assert.equal(note(3877, { value: 4159, season: 2023 }), "282 short of a career high (4,159 in 2023).");
  assert.equal(note(8, { value: 8, season: 2024 }), "Matches a career high from 2024.");
  assert.equal(note(1188, { value: 620, season: 2024 }), "A career high. The old one was 620, in 2024.");
  assert.equal(note(70.7, { value: 72.7, season: 2025 }, "average", { digits: 1 }), "Career best is 72.7, in 2025.");
  assert.equal(note(63.6, { value: 66.3, season: 2025 }, "average", { digits: 1, unit: "%" }), "Career best is 66.3%, in 2025.");
  assert.equal(note(8.1, { value: 8, season: 2024 }, "average", { digits: 1 }), "His best yet. The old one was 8.0, in 2024.");
  assert.equal(note(3, { value: 6, season: 2025 }, "fewest"), "Career best is 6, in 2025.");
  assert.equal(note(3, null, "fewest"), "");
  assert.equal(note(8, null), "None before this season.");
  assert.equal(note(12.5, { value: 14, season: 2023 }), "1.5 short of a career high (14 in 2023).");
});

test("pace counts only games still to play", () => {
  assert.equal(words.paceNote({ value: 3877 }, 14, 14), "On pace for 4,708.");
  assert.equal(words.paceNote({ value: 2000 }, 10, 14), "On pace for 2,600.");
  assert.equal(words.paceNote({ value: 4700 }, 17, 17), "");
  assert.equal(words.paceNote({ value: 63.6, kind: "average" }, 14, 14), "");
  assert.equal(words.paceNote({ value: 10, kind: "fewest" }, 14, 14), "On pace for 12.");
});

test("each player's one line picks the most telling fact", () => {
  const stat = (extra) => ({ label: "sacks", value: 3, rank: null, tied: false, games: 4, best: { value: 14, season: 2023 }, ...extra });
  const hook = (extra) => words.honorsHook({ stats: [stat(extra)] });
  assert.equal(hook({}), "3 sacks in 4 games");
  assert.equal(hook({ value: 15, rank: 1 }), "15 sacks, the most in the NFL");
  assert.equal(hook({ value: 15, rank: 1, tied: true }), "15 sacks, tied for the most in the NFL");
  assert.equal(hook({ value: 15, rank: 18 }), "15 sacks, a career high");
  assert.equal(words.honorsHook({ stats: [] }), "Hasn’t played this season");
  assert.equal(words.honorsHook({ stats: [stat()], result: "Named to the Pro Bowl" }), "Named to the Pro Bowl");
});

test("the history shows past weeks, now, and weeks to come", () => {
  const labels = (extra) => words.historyColumns({ weeks: 18, throughWeek: 15, odds: 0.3, soFar: [],
    history: [{ week: 14, odds: 0.187 }, { week: 15, odds: 0.171 }], ...extra }).map((c) => c.label + (c.odds === null ? "?" : ""));
  assert.deepEqual(labels(), ["Week 14", "Week 15", "Week 16?", "Week 17?", "Week 18?"]);
  assert.deepEqual(labels({ playing: true }), ["Week 14", "Week 15", "Now", "Week 17?", "Week 18?"]);
  assert.deepEqual(labels({ throughWeek: 18, history: [{ week: 17, odds: 0.4 }, { week: 18, odds: 1 }] }), ["Week 17", "Week 18"]);
});

test("the pick note says the odds in words", () => {
  const note = (picks, odds, extra = {}, rough = false) => words.pickNote(picks, { odds, skipped: 0, ...extra }, rough, rough ? 0 : 1);
  assert.equal(note(0, 0.171), "Tap a winner to see how the odds change.");
  assert.equal(note(1, 0.349), "The Packers get in 34.9% of the time when your pick comes true.");
  assert.equal(note(3, 0), "The Packers get in less than 1% of the time when your 3 picks come true.");
  assert.equal(note(12, 0.612, {}, true), "Rough estimate. The Packers get in 61% of the time when your 12 picks come true.");
  assert.match(note(25, 1, { skipped: 9 }, true), /only the ones that matter most/);
});

test("negative numbers use a real minus sign", () => {
  assert.equal(words.statValue({ value: -3, digits: 0 }, true), "−3");
  assert.equal(words.statValue({ value: 7, digits: 0 }, true), "+7");
});
