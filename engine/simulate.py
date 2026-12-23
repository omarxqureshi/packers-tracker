"""Plays out the rest of the season many times and works out who makes the playoffs.

This file knows the rules. It holds no teams, scores or schedule: those are
passed in, so the same code works for any season with this playoff format.

A game is written as (home, away, winner). The winner is None for a tie.
"""
import collections
import math
import os
import random
from concurrent.futures import ProcessPoolExecutor

HOME_EDGE = 0.15      # small boost for the home team, on the rating scale
RECORD_PULL = 0.6     # how strongly a rating is pulled toward the team's record


# ---------------- win chances ----------------

def chance_from_moneyline(home, away):
    """Turn two betting prices, such as -181 and +152, into the home team's win chance.

    The two raw chances add up to more than 100% because the sportsbook keeps
    a cut. Dividing by their total takes the cut out.
    """
    def raw(price):
        return -price / (100 - price) if price < 0 else 100 / (100 + price)
    h, a = raw(home), raw(away)
    return h / (h + a)


def fit_ratings(records, lines):
    """Give each team one strength number, for games that have no betting line yet.

    records: team -> (wins, losses, ties)
    lines:   list of (home, away, home win chance)

    Each team starts at a rating based on its record. Then every rating is
    nudged toward what the betting lines imply, over and over, until they settle.
    """
    start = {}
    for t, (w, l, ties) in records.items():
        start[t] = 0.5 * math.log((w + ties / 2 + 2) / (l + ties / 2 + 2))
    gaps = collections.defaultdict(list)
    for h, a, p in lines:
        gap = math.log(p / (1 - p)) - HOME_EDGE   # how much better the line says home is
        gaps[h].append((a, gap))
        gaps[a].append((h, -gap))
    rating = dict(start)
    for _ in range(1000):
        biggest = 0
        for t in rating:
            pull = sum(rating[o] + gap for o, gap in gaps[t]) + RECORD_PULL * start[t]
            new = pull / (len(gaps[t]) + RECORD_PULL)
            biggest = max(biggest, abs(new - rating[t]))
            rating[t] = new
        if biggest < 1e-10:
            break
    return rating


def chance_from_ratings(rating, home, away):
    return 1 / (1 + math.exp(-(rating[home] - rating[away] + HOME_EDGE)))


# ---------------- one finished season ----------------

class League:
    """Who plays in which division. divisions: conference -> division -> teams."""

    def __init__(self, divisions):
        self.divisions = divisions
        self.division_of = {}
        self.rivals = {}
        self.conference_teams = {}
        for conf, divs in divisions.items():
            everyone = {t for teams in divs.values() for t in teams}
            for name, teams in divs.items():
                for t in teams:
                    self.division_of[t] = (conf, name)
                    self.rivals[t] = set(teams) - {t}
                    self.conference_teams[t] = everyone - {t}


def results_by_team(games):
    """team -> list of (opponent, 1 for a win, 0 for a loss, 0.5 for a tie)"""
    by_team = collections.defaultdict(list)
    for h, a, winner in games:
        home = 0.5 if winner is None else (1 if winner == h else 0)
        by_team[h].append((a, home))
        by_team[a].append((h, 1 - home))
    return by_team


class Season:
    """Answers the questions the tiebreakers ask about one finished season."""

    def __init__(self, league, by_team, fixed_pct=None):
        self.league = league
        self.by_team = by_team
        self._pct = dict(fixed_pct or {})   # only used to check against the original simulator
        self.coin_flips = 0

    def pct(self, t):
        if t not in self._pct:
            g = self.by_team[t]
            self._pct[t] = sum(r for _, r in g) / len(g)
        return self._pct[t]

    def against(self, t, opponents):
        """Win rate against a set of teams, and how many games that covers."""
        g = [r for o, r in self.by_team[t] if o in opponents]
        return (sum(g) / len(g) if g else None), len(g)

    def division_pct(self, t):
        return self.against(t, self.league.rivals[t])[0]

    def conference_pct(self, t):
        return self.against(t, self.league.conference_teams[t])[0]

    def opponents(self, t):
        return {o for o, _ in self.by_team[t]}

    def strength_of_victory(self, t):
        beaten = [o for o, r in self.by_team[t] if r == 1]
        return sum(self.pct(o) for o in beaten) / max(1, len(beaten))

    def strength_of_schedule(self, t):
        g = self.by_team[t]
        return sum(self.pct(o) for o, _ in g) / len(g)


# ---------------- tiebreakers and seeding ----------------

def break_tie(s, tied, same_division):
    """Return the one team that wins the tie.

    Whenever a step drops a team, the rules start again from the top with the
    teams that are left. That is what the NFL does.
    """
    group = sorted(tied)
    while len(group) > 1:
        rest = {t: set(group) - {t} for t in group}
        steps = []

        # Head to head
        if same_division or len(group) == 2:
            if all(s.against(t, rest[t])[1] for t in group):
                steps.append(lambda t: s.against(t, rest[t])[0])
        else:
            # Three or more wild-card teams: it only counts if one team beat
            # all the others, or lost to all of them.
            swept_all, swept_by_all = None, None
            for t in group:
                meetings = [[r for o, r in s.by_team[t] if o == u] for u in rest[t]]
                if all(m and all(r == 1 for r in m) for m in meetings):
                    swept_all = t
                if all(m and all(r == 0 for r in m) for m in meetings):
                    swept_by_all = t
            if swept_all:
                return swept_all
            if swept_by_all:
                group.remove(swept_by_all)
                continue

        # Common opponents
        shared = set.intersection(*[s.opponents(t) for t in group]) - set(group)
        common = lambda t: s.against(t, shared)[0]
        if same_division:
            steps += [s.division_pct, common, s.conference_pct]
        else:
            steps.append(s.conference_pct)
            if min(s.against(t, shared)[1] for t in group) >= 4:
                steps.append(common)
        steps += [s.strength_of_victory, s.strength_of_schedule]

        for step in steps:
            value = {t: step(t) for t in group}
            if any(v is None for v in value.values()):
                continue
            best = max(value.values())
            left = [t for t in group if abs(value[t] - best) < 1e-9]
            if len(left) < len(group):
                group = left
                break
        else:
            s.coin_flips += 1
            return random.choice(group)
    return group[0]


def best_team(s, teams):
    """The best team by record, using tiebreakers when needed."""
    top = max(s.pct(t) for t in teams)
    tied = [t for t in teams if abs(s.pct(t) - top) < 1e-9]
    by_division = collections.defaultdict(list)
    for t in tied:
        by_division[s.league.division_of[t]].append(t)
    # Ties inside a division are settled first, then between divisions.
    leaders = [break_tie(s, g, True) for g in by_division.values()]
    return break_tie(s, leaders, False)


def playoff_seeds(s, conference, spots=7, only=None):
    """Teams that make the playoffs, in seed order."""
    divisions = [[t for t in teams if only is None or t in only]
                 for teams in s.league.divisions[conference].values()]
    winners = [best_team(s, d) for d in divisions]
    others = [t for d in divisions for t in d if t not in winners]
    seeds = []
    for pool, count in ((winners, len(winners)), (others, spots - len(winners))):
        pool = list(pool)
        for _ in range(count):
            pick = best_team(s, pool)
            seeds.append(pick)
            pool.remove(pick)
    return seeds


# ---------------- many seasons ----------------

def _play_batch(job):
    divisions, conference, spots, team, done, left, saved, count, seed = job
    random.seed(seed)
    league = League(divisions)
    base = results_by_team(done)
    out = []
    for _ in range(count):
        by_team = {t: list(g) for t, g in base.items()}
        bits = 0
        for i, (h, a, p) in enumerate(left):
            home_won = random.random() < p
            by_team[h].append((a, 1 if home_won else 0))
            by_team[a].append((h, 0 if home_won else 1))
            if home_won and saved[i] is not None:
                bits |= 1 << saved[i]
        seeds = playoff_seeds(Season(league, by_team), conference, spots)
        out.append(((seeds.index(team) + 1 if team in seeds else 0), bits))
    return out


def play_seasons(divisions, conference, spots, team, done, left, save_games, count, seed=1):
    """Play the remaining games `count` times.

    done:       finished games, as (home, away, winner)
    left:       games to play, as (home, away, home win chance)
    save_games: positions in `left` whose results the web page needs

    Returns one (seed, bits) per season. The seed is 0 when the team misses the
    playoffs. Bit number i is 1 when the home team won save_games[i].
    """
    position = {game: i for i, game in enumerate(save_games)}
    saved = [position.get(i) for i in range(len(left))]
    batches = 16
    sizes = [count // batches + (i < count % batches) for i in range(batches)]
    jobs = [(divisions, conference, spots, team, done, left, saved, n, seed * 1000 + i)
            for i, n in enumerate(sizes)]
    with ProcessPoolExecutor(os.cpu_count()) as pool:
        return [s for batch in pool.map(_play_batch, jobs) for s in batch]
