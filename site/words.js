// Turns the numbers into plain sentences. Nothing here touches the page.

export const percent = (share, digits = 0) => {
  const n = share * 100;
  if (share > 0 && n < 0.5 && digits === 0) return "under 1%";
  if (share < 1 && n > 99.5 && digits === 0) return "over 99%";
  return `${n.toFixed(digits)}%`;
};

// The big number. A small chance never shows as a flat 0, nor a big one as 100.
export function bigNumber(share, digits) {
  if (share === 0 || share === 1) return String(share * 100);
  const text = (share * 100).toFixed(digits);
  if (Number(text) === 0) return "<1";
  if (Number(text) === 100) return ">99";
  return text;
}

// Never happening in our simulated seasons isn't the same as impossible, so
// 0% and 100% are kept for when there are no games left.
export const notCertain = (share) => Math.min(0.9999, Math.max(0.0001, share));

export function ordinal(n) {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(!teen && { 1: "st", 2: "nd", 3: "rd" }[n % 10]) || "th"}`;
}

const points = (change) => Math.abs(change * 100).toFixed(1);

export const nextGame = (data) =>
  data.games.find((g) => g.home === data.team || g.away === data.team);

// The same game from our team's side: who they play, and the odds either way.
export function ourSide(game, team) {
  const home = game.home === team;
  return {
    opponent: home ? game.away : game.home,
    home,
    chance: home ? game.homeChance : 1 - game.homeChance,
    ifWin: home ? game.ifHome : game.ifAway,
    ifLose: home ? game.ifAway : game.ifHome,
  };
}

export function headline(data) {
  const game = nextGame(data);
  if (!game) {
    if (data.odds === 1) return "They’re in.";
    if (data.odds === 0) return "That’s the season.";
    return "Nothing left but to watch.";
  }
  const { opponent, ifWin, ifLose } = ourSide(game, data.team);
  const them = data.names[opponent];
  if (game.now) {
    const { chance, home } = ourSide(game, data.team);
    const lead = (game.now.home - game.now.away) * (home ? 1 : -1);
    if (lead > 0 && chance >= 0.65) return `Hold on against the ${them}.`;
    if (lead < 0 && chance <= 0.35) return `They need a comeback against the ${them}.`;
    return `It’s tight against the ${them}.`;
  }
  if (data.odds > 0.995) return "They’re as good as in.";
  if (data.odds < 0.005) return "It would take a miracle.";
  if (ifWin > 0.95) return `Beat the ${them} and they’re all but in.`;
  if (ifLose < 0.01) return `Beat the ${them}, or it’s all but over.`;
  if (ifLose < 0.1) return `Beat the ${them}, or hope for a lot of help.`;
  return `Beat the ${them} and the odds hit ${percent(ifWin)}.`;
}

// What to compare today's odds with. Once this week's games start finishing,
// that's the odds before them. Until then, it's the week before.
export function comparison(data) {
  if (data.soFar?.length || data.playing)
    return { odds: data.start.odds, moves: data.soFar, when: "before this week’s games" };
  const now = data.history.find((h) => h.week === data.throughWeek);
  const before = data.history.filter((h) => h.week < data.throughWeek).at(-1);
  return now && before ? { odds: before.odds, moves: now.moves || [], when: "last week" } : null;
}

// One sentence on how the odds moved, and why.
export function whatChanged(data) {
  const before = comparison(data);
  if (!before) return "";
  const { moves, when } = before;
  const change = data.odds - before.odds;
  if (Math.abs(change) < 0.0005) return `No change from ${when}.`;
  const up = change > 0;
  const ours = moves.find((m) => m.winner === data.team || m.loser === data.team);
  const other = moves.find((m) => m !== ours && m.change > 0 === up);
  const name = (team) => data.names[team];
  const start = `${up ? "Up" : "Down"} from ${percent(before.odds, 1)} ${when}`;
  if (!ours) return other ? `${start}, after the ${name(other.winner)} beat the ${name(other.loser)}.` : `${start}.`;
  const won = ours.winner === data.team;
  if (won === up) return `${start}, after ${won ? "beating" : "losing to"} the ${name(won ? ours.loser : ours.winner)}.`;
  if (!other) return `${start}.`;
  return won
    ? `${start}. The ${name(data.team)} won, but so did the ${name(other.winner)}.`
    : `${start}. The ${name(data.team)} lost, but so did the ${name(other.loser)}.`;
}

// Splits the week's other games into the ones worth a point or more, and the rest.
export function rootingGuide(data) {
  const week = data.throughWeek + 1;
  const others = data.games
    .filter((g) => g.week === week && g.home !== data.team && g.away !== data.team)
    .map((g) => {
      const forHome = g.ifHome >= g.ifAway;
      return {
        ...g,
        root: forHome ? g.home : g.away,
        against: forHome ? g.away : g.home,
        worth: Math.abs(g.ifHome - g.ifAway),
      };
    })
    .sort((a, b) => b.worth - a.worth);
  // The rest don't show their points, so they go by kickoff. No time yet goes last.
  const kickoff = (g) => (g.date ? Date.parse(g.date) : Number.MAX_VALUE);
  return {
    matter: others.filter((g) => g.worth >= 0.01),
    rest: others.filter((g) => g.worth < 0.01).sort((a, b) => kickoff(a) - kickoff(b)),
  };
}

export const worthText = (worth) => `${points(worth)} pts`;
export const moveText = (change) => `${change < 0 ? "−" : "+"}${points(change)} pts`;

export function scoreLine(game, data) {
  const sides = [[game.away, game.now.away], [game.home, game.now.home]];
  if (game.home === data.team) sides.reverse();
  return `${sides.map(([team, score]) => `${data.names[team]} ${score}`).join(", ")} (${game.now.clock})`;
}

// Explains the "what if" number in a sentence.
export function pickNote(picks, count, rough, digits) {
  if (!picks) return "Tap a winner to see how the odds change.";
  const made = picks === 1 ? "1 pick" : `${picks} picks`;
  if (count.skipped) {
    return `Rough estimate. Almost no simulated season matches all ${made}, so this counts only the ones that matter most.`;
  }
  const share = `${bigNumber(notCertain(count.odds), digits)}%`.replace("<", "less than ").replace(">", "more than ");
  return `${rough ? "Rough estimate. " : ""}The Packers get in ${share} of the time when your ${picks === 1 ? "pick comes" : `${made} come`} true.`;
}

export function gameTime(date, style = "short", zone) {
  if (!date) return "Time not set yet";
  const when = new Date(date);
  const day = when.toLocaleDateString("en-US", style === "long"
    ? { weekday: "long", month: "long", day: "numeric", timeZone: zone }
    : { weekday: "short", timeZone: zone });
  const time = when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
  return `${day}, ${time}`;
}

// ---------------- Odds history ----------------

// One column for each week tracked, one for right now if this week has started,
// and an empty one for each week still to come.
export function historyColumns(data) {
  const columns = data.history.map((h) => ({ label: `Week ${h.week}`, odds: h.odds }));
  const underway = Boolean(data.soFar?.length || data.playing);
  if (underway) columns.push({ label: "Now", odds: data.odds });
  const next = data.throughWeek + (underway ? 2 : 1);
  for (let week = next; week <= data.weeks; week++) columns.push({ label: `Week ${week}`, odds: null });
  return columns;
}

// ---------------- Stats ----------------

const count = (value, digits = 0) =>
  value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits || 1 });

export const statValue = (stat, signed = false) =>
  `${signed && stat.value > 0 ? "+" : ""}${count(stat.value, stat.digits)}${stat.unit ?? ""}`.replace("-", "−");

export const rankText = ({ rank, tied }) => `${tied ? "Tied " : ""}${ordinal(rank)}`;

export function careerNote({ value, best, kind = "total", digits = 0, unit = "" }) {
  if (!best) return kind === "total" ? "None before this season." : "";
  if (kind !== "total") {
    const old = `${count(best.value, digits)}${unit}`;
    // Fewer interceptions only counts as a career best once the season is over.
    return kind === "average" && value > best.value ? `His best yet. The old one was ${old}, in ${best.season}.` : `Career best is ${old}, in ${best.season}.`;
  }
  if (value > best.value) return `A career high. The old one was ${count(best.value)}, in ${best.season}.`;
  if (value === best.value) return `Matches a career high from ${best.season}.`;
  return `${count(best.value - value)} short of a career high (${count(best.value)} in ${best.season}).`;
}

// Where a total ends up if every remaining game goes like the average so far.
export function paceNote({ value, kind }, played, teamGames) {
  const left = 17 - teamGames;
  return kind === "average" || !left || !played ? "" : `On pace for ${count(Math.round(value + (value / played) * left))}.`;
}

const day = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

export const voteText = (vote, date) =>
  `${ordinal(vote.rank)} among ${vote.among} in the Pro Bowl fan vote, as of ${day(date)}.`;

const inTheNFL = (stat) =>
  stat.rank === 1 ? `${stat.tied ? "tied for the most" : "the most"} in the NFL` : `${rankText(stat).toLowerCase()} in the NFL`;

// The one line that shows before you tap.
export function honorsHook({ stats: [main], result }) {
  if (result) return result;
  if (!main) return "Hasn’t played this season";
  const total = `${count(main.value)} ${main.label}`;
  if (main.rank && main.rank <= 10) return `${total}, ${inTheNFL(main)}`;
  if (main.best && main.value > main.best.value) return `${total}, a career high`;
  return `${total} in ${main.games} ${main.games === 1 ? "game" : "games"}`;
}

export function honorsFacts(player, voteDate) {
  return [
    player.story,
    ...player.stats.map((s) => {
      const rank = s.rank && s.rank <= 32 ? `, ${inTheNFL(s)}` : "";
      return `${count(s.value)} ${s.label}${rank}. ${careerNote(s)}`;
    }),
    player.vote && voteText(player.vote, voteDate),
    player.past,
  ].filter(Boolean);
}
