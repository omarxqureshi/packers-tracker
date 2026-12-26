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

# name on the page, ESPN's category and name (several names get added up), kind, decimal places, unit
# A "total" is ranked among all quarterbacks. An "average", or a stat where "fewest" is
# best, is ranked only among those who throw often, or a backup with one throw could lead.
PASSING = [("Passing yards", "passing", ("passingYards",), "total", 0, ""),
           ("Total touchdowns", "scoring", ("passingTouchdowns", "rushingTouchdowns", "receivingTouchdowns"), "total", 0, ""),
           ("Touchdown passes", "passing", ("passingTouchdowns",), "total", 0, ""),
           ("Interceptions", "passing", ("interceptions",), "fewest", 0, ""),
           ("Completion %", "passing", ("completionPct",), "average", 1, "%"),
           ("Yards per attempt", "passing", ("yardsPerPassAttempt",), "average", 1, ""),
           ("QBR", "passing", ("adjQBR",), "average", 1, ""),
           ("Passer rating", "passing", ("QBRating",), "average", 1, "")]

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


def add_up(row, names):
    return sum(row.get(name) or 0 for name in names)


def best_before(career, category, names, season, seasons=None, fewest=False):
    """A player's best earlier season, or None if there isn't one. `seasons` limits which count."""
    names = (names,) if isinstance(names, str) else names
    table = next((c for c in career["categories"] if c["name"] == category), None)
    found = []
    for row in table["statistics"] if table else []:
        year, value = row["season"]["year"], add_up(dict(zip(table["names"], map(number, row["stats"]))), names)
        if year < season and (value or fewest) and (seasons is None or year in seasons):
            found.append((value, year))
    if not found:
        return None
    value, year = min(found) if fewest else max(found)
    return {"value": value, "season": year}


def full_seasons(career):
    """The seasons a quarterback threw enough for his averages to count."""
    table = next((c for c in career["categories"] if c["name"] == "passing"), None)
    rows = [(r["season"]["year"], dict(zip(table["names"], map(number, r["stats"])))) for r in table["statistics"]] if table else []
    return {year for year, row in rows if (row["passingAttempts"] or 0) >= ATTEMPTS_PER_GAME * 17}


def this_season(career, category, season):
    table = next((c for c in career["categories"] if c["name"] == category), None)
    rows = [r for r in table["statistics"] if r["season"]["year"] == season] if table else []
    # A player traded mid-season gets a row per team, so take the fullest one.
    rows = [dict(zip(table["names"], map(number, r["stats"]))) for r in rows]
    return max(rows, key=lambda r: r["gamesPlayed"], default=None)


def newest(listed, career, season):
    """A quarterback's numbers, from his own page if it's ahead of the league list.

    After a game, ESPN updates each player's page hours before its league lists.
    """
    row = this_season(career, "passing", season)
    if not row or (row["passingAttempts"] or 0) <= (listed["passingAttempts"] or 0):
        return listed
    scores = this_season(career, "scoring", season) or {}
    fresh = {**listed, **{name: value for name, value in {**scores, **row}.items() if value is not None}}
    # His page rounds these two, so work them out in full to rank them fairly.
    fresh["completionPct"] = 100 * fresh["completions"] / fresh["passingAttempts"]
    fresh["yardsPerPassAttempt"] = fresh["passingYards"] / fresh["passingAttempts"]
    return fresh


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
    passers = {}
    for a in page["athletes"]:
        if a["athlete"]["position"]["abbreviation"] != "QB":
            continue
        passers[a["athlete"]["id"]] = him = {"team": a["athlete"].get("teamShortName")}
        for c in a["categories"]:
            if c["name"] in ("passing", "rushing", "receiving"):
                him.update(zip(columns(page, c["name"]), c["values"]))
    most_games = max(t["Own", "general", "gamesPlayed"] for t in teams.values())

    def regular(p):
        games = teams.get(p["team"], {}).get(("Own", "general", "gamesPlayed"), most_games)
        return (p["passingAttempts"] or 0) >= ATTEMPTS_PER_GAME * games

    him = passers[who["id"]] = newest(passers[who["id"]], career, season)
    regulars = [p for p in passers.values() if regular(p)]
    stats = []
    for label, category, names, kind, digits, unit in PASSING:
        total = kind == "total"
        if not total and not regular(him):
            continue
        value, fewest = add_up(him, names), kind == "fewest"
        stats.append({"label": label, "value": round(value, digits), "digits": digits, "unit": unit, "kind": kind,
                      **place(value, [add_up(p, names) for p in (passers.values() if total else regulars)], not fewest),
                      "best": best_before(career, category, names, season, None if total else full_seasons(career), fewest)})
    return {"name": who["name"], "games": int(this_season(career, "passing", season)["gamesPlayed"]),
            "regulars": len(regulars), "stats": stats}


def team_ranks(team, teams):
    return [{"group": group, "label": label, "value": round(teams[team][key], digits), "digits": digits,
             **place(teams[team][key], [t[key] for t in teams.values()], more)}
            for group, label, *key, more, digits in TEAM for key in [tuple(key)]]


def catch_up(leaders, players, careers, season):
    """The league lists, with everyone we follow brought up to date from their own pages.

    It's done for all of them before anyone is ranked, or teammates would be
    compared with each other's old numbers.
    """
    fresh = {name: dict(league) for name, league in leaders.items()}
    for player, career in zip(players, careers):
        for s in player["stats"]:
            row, league = this_season(career, s["category"], season), leaders.get(s["name"])
            if row and league and row[s["name"]] >= min(league.values()):
                fresh[s["name"]][player["id"]] = row[s["name"]]
    return fresh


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
        rank = place(value, league.values()) if player["id"] in league else {"rank": None, "tied": False}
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
    leaders = catch_up(leaders, honors["players"], careers[1:], year)
    games = int(teams[season["team"]]["Own", "general", "gamesPlayed"])
    return {"season": year, "games": games, "quarterback": quarterback(season["quarterback"], passers, careers[0], teams, year),
            "team": team_ranks(season["team"], teams),
            "honors": {"vote": honors["vote"],
                       "players": [watched(p, c, leaders, year) for p, c in zip(honors["players"], careers[1:])]}}
