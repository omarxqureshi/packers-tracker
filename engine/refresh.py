"""Gets the latest results and betting lines, plays out the season, saves the odds.

    python3 engine/refresh.py             update the page's data
    python3 engine/refresh.py --dry-run   show the odds without saving anything

If ESPN's data looks wrong, this stops before saving, so the page keeps its
last good numbers.
"""
import argparse
import array
import collections
import datetime
import gzip
import json
import pathlib
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import simulate
import stats

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCOREBOARD = ("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard"
              "?seasontype=2&week={week}&dates={season}")


# ---------------- reading ESPN ----------------

def fetch(url, tries=3):
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=30) as reply:
                return json.load(reply)
        except (OSError, ValueError):
            if attempt == tries - 1:
                raise
            time.sleep(2 * (attempt + 1))


def moneyline_chance(competition):
    """The home team's win chance from the betting line, or None if there isn't one."""
    odds = (competition.get("odds") or [None])[0] or {}
    prices = []
    for side in ("home", "away"):
        price = ((odds.get("moneyline") or {}).get(side) or {}).get("close", {}).get("odds")
        if price == "EVEN":
            price = "+100"
        try:
            prices.append(int(price))
        except (TypeError, ValueError):
            return None
    return simulate.chance_from_moneyline(*prices)


def read_week(data, week):
    games = []
    for event in data["events"]:
        c = event["competitions"][0]
        side = {t["homeAway"]: t for t in c["competitors"]}
        status = event["status"]["type"]
        if status["name"] == "STATUS_CANCELED":
            continue
        games.append({
            "id": event["id"],
            "week": week,
            "date": event["date"] if c.get("timeValid", True) else None,   # None: not scheduled yet
            "home": side["home"]["team"]["abbreviation"],
            "away": side["away"]["team"]["abbreviation"],
            "final": bool(status.get("completed")),
            "started": status["state"] != "pre",
            "score": [int(side["home"].get("score") or 0), int(side["away"].get("score") or 0)],
            "line": moneyline_chance(c),
            "tv": " / ".join(n for b in c.get("broadcasts", []) for n in b["names"]),
            "names": {t["team"]["abbreviation"]: t["team"]["name"] for t in side.values()},
        })
    return games


def fetch_games(season):
    weeks = range(1, season["weeks"] + 1)
    urls = [SCOREBOARD.format(week=w, season=season["season"]) for w in weeks]
    with ThreadPoolExecutor(8) as pool:
        pages = list(pool.map(fetch, urls))
    return [g for w, page in zip(weeks, pages) for g in read_week(page, w)]


def check(games, season):
    """Stop if the schedule isn't complete. A wrong number is worse than an old one."""
    teams = {t for divs in season["divisions"].values() for ts in divs.values() for t in ts}
    played = collections.Counter(t for g in games for t in (g["home"], g["away"]))
    problems = []
    if len(games) != season["gamesExpected"]:
        problems.append(f"expected {season['gamesExpected']} games, got {len(games)}")
    if len({g["id"] for g in games}) != len(games):
        problems.append("the same game appears twice")
    if set(played) != teams:
        problems.append(f"unexpected or missing teams: {sorted(set(played) ^ teams)}")
    if problems:
        raise SystemExit("ESPN's data looks wrong, so nothing was saved: " + "; ".join(problems))


# ---------------- working out the odds ----------------

def winner(game):
    home, away = game["score"]
    return game["home"] if home > away else game["away"] if away > home else None


def records(games):
    table = {}
    for g in games:
        for t in (g["home"], g["away"]):
            w, l, ties = table.get(t, (0, 0, 0))
            if g["final"]:
                won = winner(g)
                w, l, ties = w + (won == t), l + (won not in (t, None)), ties + (won is None)
            table[t] = (w, l, ties)
    return table


def last_full_week(games, weeks):
    done = 0
    for w in range(1, weeks + 1):
        if not all(g["final"] for g in games if g["week"] == w):
            break
        done = w
    return done


def work_out(season, games, lines, count, seed=1):
    """Everything the page needs, plus the list of played-out seasons."""
    team = season["team"]
    table = records(games)
    left = [g for g in games if not g["final"]]
    rating = simulate.fit_ratings(
        table, [(g["home"], g["away"], lines[g["id"]]) for g in games if g["id"] in lines])
    chance = [lines.get(g["id"]) or simulate.chance_from_ratings(rating, g["home"], g["away"])
              for g in left]
    follow = set(season["whatIfTeams"])
    shown = [i for i, g in enumerate(left) if {g["home"], g["away"]} & follow]
    seasons = simulate.play_seasons(
        season["divisions"], season["conference"], season["playoffSpots"], team,
        [(g["home"], g["away"], winner(g)) for g in games if g["final"]],
        [(g["home"], g["away"], p) for g, p in zip(left, chance)],
        shown, count, seed)

    made_it = sum(1 for s, _ in seasons if s)
    seeds = collections.Counter(s for s, _ in seasons if s)
    out_games = []
    for bit, i in enumerate(shown):
        g = left[i]
        home_wins = [s for s, bits in seasons if bits >> bit & 1]
        n, k = len(home_wins), sum(1 for s in home_wins if s)
        out_games.append({
            "id": g["id"], "week": g["week"], "date": g["date"],
            "home": g["home"], "away": g["away"], "tv": g["tv"],
            "homeChance": round(chance[i], 4),
            "from": "line" if g["id"] in lines else "rating",
            "ifHome": round(k / n, 4) if n else None,
            "ifAway": round((made_it - k) / (count - n), 4) if n < count else None,
        })
    return {
        "season": season["season"], "weeks": season["weeks"], "team": team, "record": list(table[team]),
        "throughWeek": last_full_week(games, season["weeks"]),
        "odds": round(made_it / count, 4),
        "seeds": {str(k): round(v / count, 4) for k, v in sorted(seeds.items())},
        "seasons": count, "games": out_games,
        "names": {t: n for g in games for t, n in g["names"].items()},
    }, seasons


# ---------------- what changed ----------------

def week_start(previous, result):
    """How things stood before the current week's first game.

    The odds change after every game, so the starting point is remembered until
    the whole week is done. It lets us say what each result was worth.
    """
    if previous.get("start") and previous["throughWeek"] == result["throughWeek"]:
        return previous["start"]
    week = result["throughWeek"] + 1
    return {"week": week, "odds": result["odds"],
            "games": [g for g in result["games"] if g["week"] == week]}


def week_moves(start, games, team):
    """What each finished game did to the odds, biggest first."""
    results = {g["id"]: winner(g) for g in games if g["final"]}
    moves = []
    for g in start["games"]:
        won = results.get(g["id"])
        after = g["ifHome"] if won == g["home"] else g["ifAway"]
        if won is None or after is None:
            continue
        lost = g["away"] if won == g["home"] else g["home"]
        change = round(after - start["odds"], 4)
        if abs(change) >= 0.005 or team in (won, lost):
            moves.append({"winner": won, "loser": lost, "change": change})
    return sorted(moves, key=lambda m: -abs(m["change"]))


# ---------------- saving ----------------

def pack(seasons, games):
    """Squeeze every season into a few bytes: 3 bits for the seed, then 1 per game."""
    words = (3 + games + 31) // 32
    packed = array.array("I")
    for value in sorted(seed | bits << 3 for seed, bits in seasons):
        packed.extend(value >> 32 * w & 0xFFFFFFFF for w in range(words))
    if sys.byteorder == "big":
        packed.byteswap()
    return gzip.compress(packed.tobytes(), mtime=0), words


def save(path, content):
    """Write to a spare file first, so a crash can't leave half a file behind."""
    path.parent.mkdir(parents=True, exist_ok=True)
    spare = path.with_name(path.name + ".tmp")
    spare.write_bytes(content if isinstance(content, bytes)
                      else (json.dumps(content, indent=1) + "\n").encode())
    spare.replace(path)


def load(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def save_stats(season, folder, now):
    """Stats are extra. If they fail, the odds still go out and the old stats stay."""
    try:
        honors = json.loads((folder / f"{season['season']}-honors.json").read_text())
        save(ROOT / "site/data/stats.json", {"updated": now, **stats.collect(season, honors, fetch)})
        print("Saved the stats.")
    except Exception as problem:
        print(f"::warning::Kept the old stats, because the new ones failed: {problem!r}")


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--season", type=int, default=2026)
    args.add_argument("--count", type=int, default=160000)
    args.add_argument("--dry-run", action="store_true")
    args = args.parse_args()

    folder = ROOT / "season"
    season = json.loads((folder / f"{args.season}.json").read_text())
    lines_file = folder / f"{args.season}-lines.json"
    history_file = folder / f"{args.season}-history.json"

    games = fetch_games(season)
    check(games, season)
    lines = load(lines_file, {})
    # Keep the last line from before kickoff. Lines move wildly once a game starts.
    lines.update({g["id"]: round(g["line"], 4) for g in games if g["line"] and not g["started"]})

    result, seasons = work_out(season, games, lines, args.count)
    print(f"{season['team']} {'-'.join(map(str, result['record']))}, through week "
          f"{result['throughWeek']}: {result['odds']:.1%} from {args.count:,} seasons")
    for g in result["games"]:
        if season["team"] in (g["home"], g["away"]) or abs((g["ifHome"] or 0) - (g["ifAway"] or 0)) >= 0.01:
            print(f"  week {g['week']}  {g['away']:>3} at {g['home']:<3}  home chance {g['homeChance']:.0%}"
                  f" ({g['from']})  if {g['home']} wins {g['ifHome']:.1%}, if {g['away']} wins {g['ifAway']:.1%}")
    if args.dry_run:
        print("Dry run: nothing saved.")
        return

    page_file = ROOT / "site/data/odds.json"
    previous = load(page_file, {})
    history = load(history_file, [])
    week_done = result["throughWeek"]
    mid_week = any(g["final"] for g in games if g["week"] == week_done + 1)
    if week_done and not mid_week and week_done not in {h["week"] for h in history}:
        entry = {"week": week_done, "odds": result["odds"], "source": "this engine"}
        if previous.get("start", {}).get("week") == week_done:
            entry["moves"] = week_moves(previous["start"], games, season["team"])
        history.append(entry)
    blob, words = pack(seasons, len(result["games"]))
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    start = week_start(previous, result)
    result = {"updated": now, **result, "words": words, "history": history, "start": start,
              "soFar": week_moves(start, games, season["team"])}
    save(lines_file, lines)
    save(history_file, history)
    save(ROOT / "site/data/seasons.bin.gz", blob)
    save(page_file, result)
    print(f"Saved. The seasons file is {len(blob) // 1024} KB.")
    save_stats(season, folder, now)


if __name__ == "__main__":
    main()
