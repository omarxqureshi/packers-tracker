// Draws the stats sections: Jordan Love, the team, and Honors watch.
import { $, make } from "./dom.js";
import * as words from "./words.js";

// A slanted bar, filled from 0 to 1. The same facts are always in the text too.
function bar(share) {
  const fill = make("span", "");
  fill.style.width = `${Math.min(1, share) * 100}%`;
  const box = make("div", "bar", fill);
  box.setAttribute("aria-hidden", "true");
  return box;
}

function drawQuarterback(qb, games) {
  $("#qb-title").textContent = qb.name;
  $("#qb-stats").replaceChildren(...qb.stats.map((s) => make("li", `stat${s.rank <= 5 ? " top-five" : ""}`,
    make("span", "stat-name", s.label),
    make("span", "stat-value", words.statValue(s)),
    make("span", "rank", words.rankText(s)),
    ...(s.kind === "total" && s.best ? [bar(s.value / s.best.value)] : []),
    make("p", "stat-note", [words.careerNote(s), words.paceNote(s, qb.games, games)].filter(Boolean).join(" ")))));
  $("#qb-note").textContent =
    `Gold ranks are in the top five. Bars show progress toward a career high. Interceptions and averages are ranked among the ${qb.regulars} quarterbacks who throw often enough to qualify, and fewer interceptions ranks higher.`;
}

function drawTeam(rows) {
  const groups = [...new Set(rows.map((r) => r.group))];
  $("#team-stats").replaceChildren(...groups.flatMap((group) => [
    make("h3", "", group),
    make("ul", "", ...rows.filter((r) => r.group === group).map((r) => make("li", `stat team-stat${r.rank <= 5 ? " top-five" : ""}`,
      make("span", "stat-name", r.label, make("small", "", words.statValue(r, r.label === "Turnover margin"))),
      make("span", "rank", words.rankText(r)),
      bar((33 - r.rank) / 32)))),
  ]));
}

function drawHonors({ vote, players }, today) {
  $("#honors-note").textContent = today < vote.noteUntil ? vote.note : "";
  $("#honors-list").replaceChildren(...players.map((p) => make("details", "",
    make("summary", "", make("span", "", p.name, make("small", "", words.honorsHook(p)))),
    make("ul", "facts", ...words.honorsFacts(p, vote.date).map((fact) => make("li", "", fact))))));
  $("#vote-source").href = vote.url;
  $("#vote-source").textContent = vote.source;
}

export async function drawStats() {
  const reply = await fetch("data/stats.json", { cache: "no-cache" });
  if (!reply.ok) throw new Error(`stats.json: ${reply.status}`);
  const stats = await reply.json();
  drawQuarterback(stats.quarterback, stats.games);
  drawTeam(stats.team);
  drawHonors(stats.honors, new Date().toISOString().slice(0, 10));
  $("#stats").hidden = false;
}
