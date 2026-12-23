"""Gets the team's and players' stats from ESPN and works out where they rank.

Ranks are worked out here from the full league lists, so it's clear what each
one means: 1st is always best, and equal numbers share a rank.
"""
from concurrent.futures import ThreadPoolExecutor

WEB = "https://site.web.api.espn.com/apis/common/v3/sports/football/nfl"
CORE = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl"
PASSERS = (WEB + "/statistics/byathlete?isqualified=false&limit=200&category=offense%3Apassing"
           "&sort=passing.passingYards%3Adesc&season={season}&seasontype=2")
TEAMS = WEB + "/statistics/byteam?limit=50&season={season}&seasontype=2"
LEADERS = CORE + "/seasons/{season}/types/2/leaders?limit=60"
CAREER = WEB + "/athletes/{id}/stats"

# The NFL only ranks passers on averages if they throw this often.
ATTEMPTS_PER_GAME = 14

# name on the page, ESPN's name, is it an average, decimal places
PASSING = [("Passing yards", "passingYards", False, 0), ("Touchdown passes", "passingTouchdowns", False, 0),
           ("QBR", "adjQBR", True, 1), ("Passer rating", "QBRating", True, 1)]

# group, name on the page, whose numbers, ESPN's category and name, is more better, decimal places
TEAM = [("Offense", "Points a game", "Own", "passing", "totalPointsPerGame", True, 1),
        ("Offense", "Passing yards a game", "Own", "passing", "netPassingYardsPerGame", True, 1),
        ("Offense", "Rushing yards a game", "Own", "rushing", "rushingYardsPerGame", True, 1),
        ("Defense", "Points allowed a game", "Opponent", "passing", "totalPointsPerGame", False, 1),
        ("Defense", "Passing yards allowed a game", "Opponent", "passing", "netPassingYardsPerGame", False, 1),
        ("Defense", "Rushing yards allowed a game", "Opponent", "rushing", "rushingYardsPerGame", False, 1),
        ("Defense", "Takeaways", "Own", "miscellaneous", "totalTakeaways", True, 0),
        ("Overall", "Turnover margin", "Own", "miscellaneous", "turnOverDifferential", True, 0)]


def place(mine, everyone, more_is_better=True):
    """Where a number ranks, and whether anyone shares it. `everyone` includes mine."""
    mine = round(mine, 4)
    everyone = [round(v, 4) for v in everyone]
    ahead = sum(v > mine if more_is_better else v < mine for v in everyone)
    return {"rank": ahead + 1, "tied": everyone.count(mine) > 1}


def number(text):
    try:
        return float(str(text).replace(",", ""))
    except ValueError:
        return None


def columns(page, category):
    return next(c["names"] for c in page["categories"] if c["name"] == category)


def best_before(career, category, name, season, enough=lambda row: True):
    """A player's best earlier season, or None if there isn't one."""
    table = next((c for c in career["categories"] if c["name"] == category), None)
    found = []
    for row in table["statistics"] if table else []:
        row = {"season": row["season"]["year"], **dict(zip(table["names"], map(number, row["stats"])))}
        if row["season"] < season and row.get(name) and enough(row):
            found.append((row[name], row["season"]))
    if not found:
        return None
    value, year = max(found)
    return {"value": value, "season": year}


def this_season(career, category, season):
    table = next((c for c in career["categories"] if c["name"] == category), None)
    rows = [r for r in table["statistics"] if r["season"]["year"] == season] if table else []
    # A player traded mid-season gets a row per team, so take the fullest one.
    rows = [dict(zip(table["names"], map(number, r["stats"]))) for r in rows]
    return max(rows, key=lambda r: r["gamesPlayed"], default=None)


def team_numbers(page):
    """Each team's stats as {team: {(whose, category, name): value}}."""
    result = {}
    for team in page["teams"]:
        numbers = {}
        for c in team["categories"]:
            whose = c["displayName"].split()[0]
            for name, value in zip(columns(page, c["name"]), c["values"]):
                numbers[whose, c["name"], name] = value
        result[team["team"]["abbreviation"]] = numbers
    return result


def quarterback(who, page, career, teams, season):
    names = columns(page, "passing")
    passers = {}
    for a in page["athletes"]:
        values = next(c["values"] for c in a["categories"] if c["name"] == "passing")
        passers[a["athlete"]["id"]] = {"team": a["athlete"].get("teamShortName"), **dict(zip(names, values))}
    most_games = max(t["Own", "general", "gamesPlayed"] for t in teams.values())

    def regular(p):
        games = teams.get(p["team"], {}).get(("Own", "general", "gamesPlayed"), most_games)
        return (p["passingAttempts"] or 0) >= ATTEMPTS_PER_GAME * games

    him = passers[who["id"]]
    regulars = [p for p in passers.values() if regular(p)]
    stats = []
    for label, name, average, digits in PASSING:
        if average and not regular(him):
            continue
        group = regulars if average else passers.values()
        best = best_before(career, "passing", name, season,
                           (lambda row: row["passingAttempts"] >= ATTEMPTS_PER_GAME * 17) if average else lambda row: True)
        stats.append({"label": label, "value": round(him[name], digits), "digits": digits,
                      **place(him[name], [p[name] or 0 for p in group]), "best": best, "average": average})
    return {"name": who["name"], "games": int(this_season(career, "passing", season)["gamesPlayed"]),
            "regulars": len(regulars), "stats": stats}


def team_ranks(team, teams):
    return [{"group": group, "label": label, "value": round(teams[team][key], digits), "digits": digits,
             **place(teams[team][key], [t[key] for t in teams.values()], more)}
            for group, label, *key, more, digits in TEAM for key in [tuple(key)]]


def watched(player, career, leaders, season):
    """One player on the honors watch. The facts come from the hand-edited file."""
    stats = []
    for s in player["stats"]:
        row = this_season(career, s["category"], season)
        if not row:
            continue
        value = row[s["name"]]
        # The leaders list stops at 60 players. Off the list means no rank.
        league = leaders.get(s["name"], {})
        rank = place(value, league.values()) if value in league.values() else {"rank": None, "tied": False}
        stats.append({"label": s["label"], "value": value, **rank, "games": int(row["gamesPlayed"]),
                      "best": best_before(career, s["category"], s["name"], season)})
    return {**{k: player[k] for k in ("name", "position", "vote", "past", "story", "result") if k in player}, "stats": stats}


def collect(season, honors, fetch):
    year = season["season"]
    ids = [season["quarterback"]["id"]] + [p["id"] for p in honors["players"]]
    urls = [u.format(season=year) for u in (PASSERS, TEAMS, LEADERS)] + [CAREER.format(id=i) for i in ids]
    with ThreadPoolExecutor(8) as pool:
        passers, teams, leaders, *careers = pool.map(fetch, urls)
    teams = team_numbers(teams)
    if len(teams) != 32:
        raise ValueError(f"expected stats for 32 teams, got {len(teams)}")
    leaders = {c["name"]: {x["athlete"]["$ref"].split("?")[0].split("/")[-1]: x["value"] for x in c["leaders"]}
               for c in leaders["categories"]}
    games = int(teams[season["team"]]["Own", "general", "gamesPlayed"])
    return {"season": year, "games": games, "quarterback": quarterback(season["quarterback"], passers, careers[0], teams, year),
            "team": team_ranks(season["team"], teams),
            "honors": {"vote": honors["vote"],
                       "players": [watched(p, c, leaders, year) for p, c in zip(honors["players"], careers[1:])]}}
