"""Checks on the stats, using small made-up lists. Run with: python3 -m unittest discover engine/tests"""
import contextlib
import io
import json
import pathlib
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import refresh
import stats

SEASON = json.loads((HERE.parent.parent / "season/2026.json").read_text())
HONORS = json.loads((HERE.parent.parent / "season/2026-honors.json").read_text())


def career(category, names, *rows):
    return {"categories": [{"name": category, "names": names, "statistics": [
        {"season": {"year": year}, "stats": list(numbers)} for year, *numbers in rows]}]}


class Ranks(unittest.TestCase):
    def test_first_is_best_either_way(self):
        self.assertEqual(stats.place(30, [30, 20, 10]), {"rank": 1, "tied": False})
        self.assertEqual(stats.place(30, [30, 20, 10], more_is_better=False), {"rank": 3, "tied": False})

    def test_equal_numbers_share_a_rank(self):
        self.assertEqual(stats.place(11, [15, 11, 11, 9]), {"rank": 2, "tied": True})
        self.assertEqual(stats.place(9, [15, 11, 11, 9]), {"rank": 4, "tied": False})


class Careers(unittest.TestCase):
    names = ["gamesPlayed", "passingAttempts", "passingYards", "QBRating"]
    love = career("passing", names, (2022, "4", "21", "195", "112.2"), (2023, "17", "579", "4,159", "96.1"),
                  (2026, "14", "494", "3,877", "98.9"))

    def test_best_leaves_out_this_season(self):
        self.assertEqual(stats.best_before(self.love, "passing", "passingYards", 2026), {"value": 4159, "season": 2023})
        self.assertIsNone(stats.best_before(self.love, "passing", "passingYards", 2022))

    def test_a_few_throws_cant_be_a_career_best_average(self):
        best = stats.best_before(self.love, "passing", "QBRating", 2026, stats.full_seasons(self.love))
        self.assertEqual(best, {"value": 96.1, "season": 2023})

    def test_fewest_interceptions(self):
        picks = career("passing", ["gamesPlayed", "passingAttempts", "interceptions"],
                       (2022, "4", "21", "0"), (2023, "17", "579", "11"), (2025, "15", "439", "6"), (2026, "14", "494", "3"))
        self.assertEqual(stats.best_before(picks, "passing", "interceptions", 2026, stats.full_seasons(picks), fewest=True),
                         {"value": 6, "season": 2025})

    def test_total_touchdowns_add_up(self):
        scores = career("scoring", ["passingTouchdowns", "rushingTouchdowns", "receivingTouchdowns"],
                        (2023, "32", "4", "0"), (2024, "34", "1", "0"), (2026, "29", "4", "0"))
        self.assertEqual(stats.best_before(scores, "scoring", tuple(scores["categories"][0]["names"]), 2026), {"value": 36, "season": 2023})

    def test_traded_player_uses_the_full_row(self):
        traded = career("defensive", ["gamesPlayed", "sacks"], (2026, "5", "2"), (2026, "14", "9"), (2026, "9", "7"))
        self.assertEqual(stats.this_season(traded, "defensive", 2026)["sacks"], 9)

    def test_no_games_yet(self):
        self.assertIsNone(stats.this_season(self.love, "defensive", 2026))


class Quarterback(unittest.TestCase):
    def test_who_he_is_ranked_against(self):
        names = [("passing", ["passingAttempts", "interceptions", "passingTouchdowns", "passingYards", "completionPct", "yardsPerPassAttempt", "adjQBR", "QBRating"]),
                 ("rushing", ["rushingTouchdowns"]), ("receiving", ["receivingTouchdowns"])]

        def player(id, position, attempts, picks, thrown, run, pct):
            return {"athlete": {"id": id, "teamShortName": "GB", "position": {"abbreviation": position}}, "categories": [
                {"name": "passing", "values": [attempts, picks, thrown, 3000, pct, 7, 60, 90]},
                {"name": "rushing", "values": [run]}, {"name": "receiving", "values": [None]}]}

        page = {"categories": [{"name": n, "names": c} for n, c in names], "athletes": [
            player("love", "QB", 494, 10, 29, 4, 63.6), player("runner", "QB", 400, 12, 25, 9, 60),
            player("backup", "QB", 3, 0, 1, 0, 100), player("back", "RB", 1, 0, 1, 40, 100)]}
        love = career("passing", ["gamesPlayed", "passingAttempts"], (2026, "14", "494"))
        result = stats.quarterback({"id": "love", "name": "Love"}, page, love, {"GB": {("Own", "general", "gamesPlayed"): 14}}, 2026)
        found = {s["label"]: (s["value"], s["rank"]) for s in result["stats"]}
        self.assertEqual(found["Total touchdowns"], (33, 2))       # the running back doesn't count
        self.assertEqual(found["Touchdown passes"], (29, 1))
        self.assertEqual(found["Interceptions"], (10, 1))          # nor does the backup's zero
        self.assertEqual(found["Completion %"], (63.6, 1))


class LeagueListBehind(unittest.TestCase):
    """After a game, a player's own page is ahead of ESPN's league lists for hours."""
    names = ["gamesPlayed", "completions", "passingAttempts", "completionPct", "passingYards", "passingTouchdowns", "interceptions"]
    listed = {"team": "GB", "completions": 314, "passingAttempts": 494, "completionPct": 63.563, "passingYards": 3877,
              "passingTouchdowns": 29, "rushingTouchdowns": 4, "interceptions": 10}

    def test_uses_his_page_when_it_is_ahead(self):
        page = career("passing", self.names, (2026, "15", "335", "531", "63.1", "4,147", "31", "12"))
        fresh = stats.newest(self.listed, page, 2026)
        self.assertEqual((fresh["passingYards"], fresh["passingTouchdowns"], fresh["interceptions"]), (4147, 31, 12))
        self.assertAlmostEqual(fresh["completionPct"], 63.089, places=3)
        self.assertEqual((fresh["team"], fresh["rushingTouchdowns"]), ("GB", 4))   # the rest stays

    def test_keeps_the_list_when_his_page_is_not_ahead(self):
        for attempts in ("494", "460"):
            page = career("passing", self.names, (2026, "14", "314", attempts, "63.6", "3,877", "29", "10"))
            self.assertIs(stats.newest(self.listed, page, 2026), self.listed)

    def test_teammates_are_ranked_on_new_numbers(self):
        def player(id):
            return {"id": id, "name": id, "stats": [{"category": "receiving", "name": "receivingYards", "label": "receiving yards"}]}

        def ranks(watson, golden):
            players = [player("watson"), player("golden")]
            pages = [career("receiving", ["gamesPlayed", "receivingYards"], (2026, "15", yards)) for yards in (watson, golden)]
            league = {"receivingYards": {"a": 1300, "b": 1200, "watson": 1188, "golden": 1160, "c": 1000}}
            fresh = stats.catch_up(league, players, pages, 2026)
            return [stats.watched(p, page, fresh, 2026)["stats"][0]["rank"] for p, page in zip(players, pages)]

        self.assertEqual(ranks("1,245", "1,225"), [2, 3])      # both pass b, and aren't counted twice
        self.assertEqual(ranks("1,188", "1,160"), [3, 4])      # nothing new, nothing changes

    def test_below_the_list_has_no_rank(self):
        player = {"id": "x", "name": "X", "stats": [{"category": "receiving", "name": "receivingYards", "label": "receiving yards"}]}
        page = career("receiving", ["gamesPlayed", "receivingYards"], (2026, "15", "90"))
        fresh = stats.catch_up({"receivingYards": {"a": 1300}}, [player], [page], 2026)
        self.assertIsNone(stats.watched(player, page, fresh, 2026)["stats"][0]["rank"])


class HandEditedFile(unittest.TestCase):
    def test_has_what_the_page_needs(self):
        self.assertTrue({"date", "source", "url", "note", "noteUntil"} <= set(HONORS["vote"]))
        for player in HONORS["players"]:
            self.assertTrue({"id", "name", "stats", "past"} <= set(player), player["name"])


class Failures(unittest.TestCase):
    def test_bad_stats_never_stop_the_odds(self):
        fetch, saved = refresh.fetch, []
        save = refresh.save
        refresh.fetch = lambda url: {"code": 400}
        refresh.save = lambda *a: saved.append(a)
        try:
            with contextlib.redirect_stdout(io.StringIO()) as printed:
                refresh.save_stats(SEASON, HERE.parent.parent / "season", "now")
        finally:
            refresh.fetch, refresh.save = fetch, save
        self.assertEqual(saved, [])
        self.assertIn("Kept the old stats", printed.getvalue())


if __name__ == "__main__":
    unittest.main()
