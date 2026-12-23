// Loads the odds and draws the page.
import { findEdge, goldShape, heightAt } from "./cut.js";
import { $, make } from "./dom.js";
import { LiveScores, liveView } from "./live.js";
import { ROUGH, Seasons } from "./seasons.js";
import { drawStats } from "./stats.js";
import * as words from "./words.js";

const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---------------- The Cut ----------------

// A Cut is two copies of the same content, one green and one gold. The gold copy
// sits on top and is trimmed along the slanted edge, so anything the edge
// crosses changes color exactly there.
class Cut {
  constructor(box) {
    this.box = box;
    this.green = $(".face", box);
    this.gold = this.green.cloneNode(true);
    this.gold.classList.add("gold");
    this.gold.setAttribute("aria-hidden", "true");
    for (const node of this.gold.querySelectorAll("[id]")) node.removeAttribute("id");
    box.append(this.gold);
    this.rides = [...box.querySelectorAll(".ride")];
    this.numbers = [...box.querySelectorAll(".number")];
    this.marks = [...box.querySelectorAll(".mark line")];
    new ResizeObserver(() => this.draw()).observe(box);
  }

  // Shows a share from 0 to 1. `before` is last week's share, drawn as a thin line.
  show(share, before) {
    this.share = share;
    if (before !== undefined) this.before = before;
    this.draw();
  }

  draw() {
    const { clientWidth: width, clientHeight: height } = this.box;
    if (!width || this.share === undefined) return;
    const start = findEdge(width, height, this.share);
    this.gold.style.clipPath = goldShape(width, height, start);

    for (const n of this.numbers) n.firstChild.data = words.bigNumber(this.share, Number(n.dataset.digits));

    if (this.rides.length) this.placeNumber(start, height);
    if (this.before !== undefined) {
      const old = findEdge(width, height, this.before);
      for (const line of this.marks) {
        line.setAttribute("y1", old);
        line.setAttribute("x2", width);
        line.setAttribute("y2", heightAt(old, width));
      }
    }
  }

  placeNumber(start, height) {
    // The number rides the edge, but never covers the headline or leaves the box.
    const number = this.numbers[0];
    const half = number.offsetHeight / 2;
    const label = this.rides[0].offsetHeight - number.offsetHeight;
    const left = this.rides[0].offsetLeft;
    // On a wide screen the number sits beside the headline, so it can go higher.
    const words = [...this.box.querySelectorAll(".face:first-child :is(h1, .since)")];
    const beside = words.length && words.every((p) => left >= p.offsetLeft + p.offsetWidth);
    const above = $(beside ? ".top" : ".above", this.box);
    const top = above.offsetTop + above.offsetHeight + label + half + 16;
    const middle = heightAt(start, left + number.offsetWidth / 2);
    const y = Math.max(Math.min(middle, height - half - 18), Math.min(top, height - half - 18));
    for (const ride of this.rides) ride.style.transform = `translateY(${(y - half - label).toFixed(2)}px)`;
  }

  // Slides to a new share, so you see which way the odds went. If it's already
  // moving, it carries on from wherever it is.
  slide(to, { from = this.share, wait = 0, time = 260 } = {}) {
    cancelAnimationFrame(this.frame);
    if (calm.matches || from === undefined || from === to) return this.show(to);
    const began = performance.now() + wait;
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - began) / time));
      const eased = wait ? (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2) : 1 - (1 - t) ** 4;
      this.show(from + (to - from) * eased);
      if (t < 1) this.frame = requestAnimationFrame(step);
    };
    this.show(from);
    this.frame = requestAnimationFrame(step);
  }
}

// ---------------- Sections ----------------
// Each of these can run again when a live game changes the numbers.

const cuts = {};   // the Cuts on the page, by element id

function cut(id) {
  return (cuts[id] ??= new Cut($(`#${id}`)));
}

// Fills in text in both the green and gold copies.
function fill(name, text) {
  for (const node of document.querySelectorAll(`.${name}`)) node.textContent = text;
}

function drawHero(data) {
  fill("record", data.record.filter((n, i) => i < 2 || n).join("–"));
  fill("week", data.playing ? "Live" : data.throughWeek < data.weeks ? `Week ${data.throughWeek + 1}` : "Final");
  fill("headline", words.headline(data));
  fill("since", words.whatChanged(data));
  const before = words.comparison(data)?.odds;
  const odds = data.games.length ? words.notCertain(data.odds) : data.odds;
  const first = !cuts.cut;
  const hero = cut("cut");
  if (first && before !== undefined) {
    hero.show(before, before);
    hero.slide(odds, { wait: 350, time: 700 });
  } else if (first) hero.show(odds);
  else {
    hero.before = before;
    hero.slide(odds);
  }
}

function drawOurGame(data) {
  const game = words.nextGame(data);
  const show = Boolean(game) && game.week === data.throughWeek + 1;
  $("#our-game").hidden = !show;
  if (!show) return;
  const side = words.ourSide(game, data.team);
  const them = data.names[side.opponent];
  $("#matchup").textContent = side.home ? `${them} at Packers` : `Packers at ${them}`;
  $("#kickoff").textContent = game.now
    ? words.scoreLine(game, data)
    : words.gameTime(game.date, "long") + (game.tv ? ` on ${game.tv}` : "");
  $("#our-chance").textContent = game.now
    ? `Right now, the Packers have a ${words.percent(side.chance)} chance to win.`
    : `${game.from === "line" ? "Betting lines give" : "Team ratings give"} the Packers a ${words.percent(side.chance)} chance to win.`;
  cut("if-win").slide(words.notCertain(side.ifWin ?? 0));
  cut("if-lose").slide(words.notCertain(side.ifLose ?? 0));
}

function row(teams, worth, when) {
  return make("li", "game", make("span", "teams", teams),
    ...(worth ? [make("span", "worth", worth)] : []), ...(when ? [make("span", "when", when)] : []));
}

function drawSoFar(data) {
  $("#so-far").hidden = !data.soFar.length;
  $("#so-far ul").replaceChildren(...data.soFar.map((m) =>
    row(`${data.names[m.winner]} beat the ${data.names[m.loser]}`, words.moveText(m.change))));
}

function drawRooting(data) {
  const { matter, rest } = words.rootingGuide(data);
  const when = (g) => (g.now ? words.scoreLine(g, data) : words.gameTime(g.date));
  $("#rooting").hidden = !matter.length && !rest.length;
  $("#matter").replaceChildren(...matter.map((g) =>
    row(`${data.names[g.root]} over ${data.names[g.against]}`, words.worthText(g.worth), when(g))));
  $("#nothing").hidden = matter.length > 0;
  $("#rest").hidden = !rest.length;
  $("#rest summary span").textContent = matter.length
    ? `The other ${rest.length === 1 ? "game barely matters" : `${rest.length} games barely matter`}`
    : rest.length === 1 ? "See the other game" : `See the ${rest.length} games`;
  $("#rest ul").replaceChildren(...rest.map((g) =>
    row(`${data.names[g.away]} at ${data.names[g.home]}`, null, when(g))));
}

// One small Cut per week. Weeks still to come stay empty.
function drawHistory(data) {
  const columns = words.historyColumns(data);
  const key = columns.map((c) => c.label).join();
  if (key !== drawHistory.key) {
    drawHistory.key = key;
    $("#weeks").replaceChildren(...columns.map((c) => make("li", c.odds === null ? "to-come" : "",
      make("span", "week-odds", ""), make("div", "cut", make("div", "face")), make("span", "week-name", c.label))));
    drawHistory.cuts = [...document.querySelectorAll("#weeks .cut")].map((box) => new Cut(box));
  }
  columns.forEach((c, i) => {
    if (c.odds === null) return;
    $(`#weeks li:nth-child(${i + 1}) .week-odds`).textContent = `${words.bigNumber(c.odds, 1)}%`;
    drawHistory.cuts[i].show(c.odds);
  });
  $("#history-note").textContent = `The odds after each week’s games. Tracking began in Week ${data.history[0]?.week}.`;
  const last = data.history.at(-1);
  $("#moved").hidden = !last?.moves?.length;
  if (!last?.moves?.length) return;
  $("#moved h3").textContent = `What moved them in Week ${last.week}`;
  $("#moved ul").replaceChildren(...last.moves.map((m) =>
    row(`${data.names[m.winner]} beat the ${data.names[m.loser]}`, words.moveText(m.change))));
}

function drawFooter(data, trouble) {
  const now = new Date(data.playing ? Date.now() : data.updated).toLocaleString("en-US",
    { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  $("#updated").textContent = data.playing ? `Live odds, updated ${now}` : `Updated ${now}`;
  $("#trouble").hidden = !trouble && !data.tie;
  $("#trouble").textContent = trouble
    ? "Live scores aren’t loading, so these odds may be behind."
    : "A game ended in a tie. It will count at the next update.";
  $("#method").textContent =
    `The odds come from playing out the rest of the season ${data.seasons.toLocaleString("en-US")} times. Win chances come from betting lines, or team ratings when there’s no line yet.`;
  const [before, latest] = data.history.slice(-2);
  const mixed = latest && before.source !== latest.source && !data.soFar.length;
  $("#source-note").hidden = !mixed;
  if (mixed) $("#source-note").textContent =
    `Last week’s ${words.percent(before.odds, 1)} used an earlier set of win chances, so part of the change is the new source.`;
}

function draw(data, trouble = false) {
  drawHero(data);
  drawOurGame(data);
  drawSoFar(data);
  drawRooting(data);
  drawHistory(data);
  $("#this-week").hidden = $("#our-game").hidden && $("#so-far").hidden && $("#rooting").hidden;
  drawFooter(data, trouble);
}

// ---------------- What if ----------------

class WhatIf {
  constructor(saved, seasons) {
    this.saved = saved;         // the games in the order the seasons file uses
    this.seasons = seasons;
    this.picks = new Map();     // game id -> the team picked to win
    $("#picks").addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (button) this.pick(button.dataset.game, button.dataset.team);
    });
    $("#week-tabs").addEventListener("click", (event) => {
      const tab = event.target.closest("button");
      if (tab) this.showWeek(Number(tab.dataset.week));
    });
    $("#win-out").addEventListener("click", () => {
      for (const g of this.data.games)
        if (g.home === saved.team || g.away === saved.team) this.picks.set(g.id, saved.team);
      this.count();
    });
    $("#clear").addEventListener("click", () => {
      this.picks.clear();
      this.count();
    });
  }

  pick(id, team) {
    if (this.picks.get(id) === team) this.picks.delete(id);
    else this.picks.set(id, team);
    this.count();
  }

  update(data) {
    this.data = data;
    $("#what-if").hidden = !data.games.length;
    const ids = data.games.map((g) => g.id).join();
    if (ids !== this.ids) {   // rebuild only when a game finishes, so taps aren't lost
      this.ids = ids;
      for (const id of this.picks.keys()) if (!data.games.some((g) => g.id === id)) this.picks.delete(id);
      this.build();
    }
    this.count();
  }

  build() {
    const { data } = this;
    const ours = (g) => g.home === data.team || g.away === data.team;
    const swing = (g) => Math.abs(g.ifHome - g.ifAway);
    const weeks = [...new Set(data.games.map((g) => g.week))];
    $("#week-tabs").replaceChildren(...weeks.map((week) => {
      const tab = make("button", "", make("span", "", `Week ${week}`), make("small", ""));
      tab.type = "button";
      tab.dataset.week = week;
      return tab;
    }));
    $("#picks").replaceChildren(...weeks.map((week) => {
      const games = data.games.filter((g) => g.week === week).sort((a, b) => ours(b) - ours(a) || swing(b) - swing(a));
      const box = make("div", "week-picks",
        ...games.map((g) => {
          const side = (team) => {
            const button = make("button", "", make("span", "", data.names[team]), make("small", ""));
            Object.assign(button.dataset, { game: g.id, team });
            button.type = "button";
            return button;
          };
          const pair = make("div", "pair", side(g.away), side(g.home));
          pair.setAttribute("role", "group");
          pair.setAttribute("aria-label", `${data.names[g.away]} at ${data.names[g.home]}`);
          return pair;
        }));
      box.dataset.week = week;
      return box;
    }));
    // Stay on the week you were looking at, unless its games are all over.
    this.showWeek(weeks.includes(this.week) ? this.week : weeks[0]);
  }

  showWeek(week) {
    this.week = week;
    for (const tab of document.querySelectorAll("#week-tabs button")) tab.setAttribute("aria-pressed", Number(tab.dataset.week) === week);
    for (const box of document.querySelectorAll(".week-picks")) box.classList.toggle("shown", Number(box.dataset.week) === week);
  }

  count() {
    const { data, picks } = this;
    const results = new Map(data.results);
    this.saved.games.forEach((g, i) => { if (picks.has(g.id)) results.set(i, picks.get(g.id) === g.home); });
    const answer = picks.size ? this.seasons.odds(results, data.live) : { odds: data.odds, skipped: 0 };
    const rough = picks.size > 0 && answer.sample < ROUGH;

    const strip = cut("strip");
    strip.before = data.odds;
    strip.numbers.forEach((n) => { n.dataset.digits = rough ? 0 : 1; });
    const odds = words.notCertain(answer.odds);
    strip.slide(odds);
    fill("pick-count", picks.size ? `${picks.size} pick${picks.size === 1 ? "" : "s"}` : "No picks yet");
    $("#pick-note").textContent = words.pickNote(picks.size, answer, rough, rough ? 0 : 1);
    $("#clear").hidden = !picks.size;

    for (const button of document.querySelectorAll("#picks button")) {
      const { game: id, team } = button.dataset;
      const g = data.games.find((x) => x.id === id);
      button.setAttribute("aria-pressed", picks.get(id) === team);
      button.lastChild.textContent = words.percent(team === g.home ? g.homeChance : 1 - g.homeChance);
      button.parentNode.classList.toggle("picked", picks.has(id));
    }
    for (const tab of document.querySelectorAll("#week-tabs button")) {
      const games = data.games.filter((g) => g.week === Number(tab.dataset.week));
      const made = games.filter((g) => picks.has(g.id)).length;
      tab.lastChild.textContent = made ? `${made} of ${games.length} picked` : `${games.length} game${games.length === 1 ? "" : "s"}`;
      tab.classList.toggle("has-picks", made > 0);
    }
  }
}

// ---------------- Starting up ----------------

async function start() {
  try {
    const reply = await fetch("data/odds.json", { cache: "no-cache" });
    if (!reply.ok) throw new Error(`odds.json: ${reply.status}`);
    const data = await reply.json();
    document.body.dataset.state = "ready";
    draw(data);
    // Stats are extra. If they don't load, their sections stay hidden.
    drawStats().catch((error) => console.warn(error));
    await startLive(data);
  } catch (error) {
    console.error(error);
    if (document.body.dataset.state !== "ready") document.body.dataset.state = "failed";
  }
}

// The seasons file is bigger, so it loads after the page is already showing.
async function startLive(data) {
  if (!data.games.length) return;
  // The date in the address stops the browser pairing new odds with old seasons.
  const seasons = await Seasons.load(`data/seasons.bin.gz?v=${data.updated}`, data.words, data.games.map((g) => g.homeChance));
  if (Math.abs(seasons.odds().odds - data.odds) > 0.001) throw new Error("The seasons file doesn't match the odds.");
  let view = liveView(data, seasons, new Map(), new Map());
  const whatIf = new WhatIf(data, seasons);
  whatIf.update(view);
  new LiveScores(data, (scores, chances) => {
    view = liveView(data, seasons, scores, chances);
    draw(view);
    whatIf.update(view);
  }, () => draw(view, true)).look();
}

start();
