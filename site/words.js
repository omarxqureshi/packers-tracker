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
  return { matter: others.filter((g) => g.worth >= 0.01), rest: others.filter((g) => g.worth < 0.01) };
}

export const worthText = (worth) => `${points(worth)} pts`;
export const moveText = (change) => `${change < 0 ? "−" : "+"}${points(change)} pts`;

export function scoreLine(game, data) {
  const sides = [[game.away, game.now.away], [game.home, game.now.home]];
  if (game.home === data.team) sides.reverse();
  return `${sides.map(([team, score]) => `${data.names[team]} ${score}`).join(", ")} (${game.now.clock})`;
}

// Explains the "what if" number in a sentence.
export function pickNote(picks, count, rough) {
  if (!picks) return "Tap a winner to see how the odds change.";
  const made = picks === 1 ? "1 pick" : `${picks} picks`;
  if (count.skipped) {
    return `Rough estimate. Almost no simulated season matches all ${made}, so this counts only the ones that matter most.`;
  }
  const start = rough ? "Rough estimate. " : "";
  return `${start}That’s how often the Packers get in when your ${picks === 1 ? "pick comes" : `${made} come`} true.`;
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
