"""Checks on the engine. Run with: python3 -m unittest discover engine/tests"""
import gzip
import json
import pathlib
import struct
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import refresh
import simulate

SEASON = json.loads((HERE.parent.parent / "season/2026.json").read_text())
ORIGINAL = json.loads((HERE / "fixtures/original.json").read_text())
PAST = json.loads((HERE / "fixtures/past_seasons.json").read_text())
LEAGUE = simulate.League(SEASON["divisions"])


class MatchesOriginal(unittest.TestCase):
    """The cleaned-up engine must agree with the simulator we started from."""

    def test_ratings(self):
        mine = simulate.fit_ratings(ORIGINAL["records"], ORIGINAL["linesWeek14"])
        for team, theirs in ORIGINAL["ratings"].items():
            self.assertAlmostEqual(mine[team], theirs, places=6, msg=team)

    def test_same_playoff_teams_in_every_season(self):
        # The original never simulated these teams, so it used their fixed records.
        fixed = {t: (w + n / 2) / (w + l + n) for t, (w, l, n) in ORIGINAL["records"].items()
                 if t not in ORIGINAL["contenders"]}
        done = [tuple(g) for g in ORIGINAL["done"]]
        different = []
        for i, (results, seeds) in enumerate(ORIGINAL["seasons"]):
            games = done + [(h, a, h if r == "1" else a)
                            for (h, a, _), r in zip(ORIGINAL["left"], results)]
            s = simulate.Season(LEAGUE, simulate.results_by_team(games), fixed)
            mine = simulate.playoff_seeds(s, "NFC", only=set(ORIGINAL["contenders"]))
            if mine != seeds and not s.coin_flips:   # a coin flip may land differently
                different.append((i, seeds, mine))
        self.assertEqual(different, [])


class MatchesRealSeasons(unittest.TestCase):
    """Feed in five real seasons and compare with the real playoff seeds."""

    def test_real_seeds(self):
        for year, season in PAST.items():
            games = [(h, a, h if x > y else a if y > x else None) for h, a, x, y in season["games"]]
            for conference, real in season["seeds"].items():
                with self.subTest(year=year, conference=conference):
                    s = simulate.Season(LEAGUE, simulate.results_by_team(games))
                    self.assertEqual(simulate.playoff_seeds(s, conference), real)


class SweepRule(unittest.TestCase):
    """Three tied wild-card teams: beating (or losing to) both others decides it.

    DAL and SEA never meet here. If they did, another rule could reach the same
    answer and hide a broken sweep rule.
    """

    def tie(self, games):
        s = simulate.Season(LEAGUE, simulate.results_by_team(games))
        return simulate.break_tie(s, ["GB", "DAL", "SEA"], False)

    def test_beating_both_wins_the_tie(self):
        # GB has the worst conference record, so only the sweep can save it.
        games = [("GB", "DAL", "GB"), ("GB", "SEA", "GB"),
                 ("GB", "CHI", "CHI"), ("GB", "DET", "DET"), ("GB", "MIN", "MIN"),
                 ("DAL", "NYG", "DAL"), ("DAL", "PHI", "DAL"), ("SEA", "SF", "SEA"), ("SEA", "ARI", "SEA")]
        self.assertEqual(self.tie(games), "GB")

    def test_losing_to_both_is_out(self):
        # GB has the best conference record but lost to both, so DAL and SEA
        # are left, and DAL has the better conference record of those two.
        games = [("GB", "DAL", "DAL"), ("GB", "SEA", "SEA"),
                 *[("GB", t, "GB") for t in ("CHI", "DET", "MIN", "TB", "NO", "ATL")],
                 ("DAL", "NYG", "DAL"), ("DAL", "PHI", "PHI"), ("SEA", "SF", "SF"), ("SEA", "ARI", "ARI")]
        self.assertEqual(self.tie(games), "DAL")


class SmallPieces(unittest.TestCase):
    def test_moneyline(self):
        self.assertAlmostEqual(simulate.chance_from_moneyline(-110, -110), 0.5)
        self.assertAlmostEqual(simulate.chance_from_moneyline(-181, 152), 0.6188, places=3)

    def test_packing_keeps_every_season(self):
        for games in (5, 25, 29, 30, 60):
            seasons = [(7, (1 << games) - 1), (0, 0), (3, 1 << games - 1), (0, 5)]
            blob, words = refresh.pack(seasons, games)
            raw = gzip.decompress(blob)
            numbers = struct.unpack(f"<{len(raw) // 4}I", raw)
            back = []
            for i in range(0, len(numbers), words):
                value = sum(n << 32 * k for k, n in enumerate(numbers[i:i + words]))
                back.append((value & 7, value >> 3))
            self.assertEqual(sorted(back), sorted(seasons))

    def test_what_each_result_was_worth(self):
        start = {"week": 1, "odds": 0.2, "games": [
            {"id": "a", "home": "CHI", "away": "GB", "ifHome": 0.1, "ifAway": 0.4},
            {"id": "b", "home": "SEA", "away": "LAR", "ifHome": 0.17, "ifAway": 0.25},
            {"id": "c", "home": "KC", "away": "SF", "ifHome": 0.201, "ifAway": 0.2}]}
        games = [{"id": "a", "final": True, "home": "CHI", "away": "GB", "score": [7, 10]},
                 {"id": "b", "final": True, "home": "SEA", "away": "LAR", "score": [21, 3]},
                 {"id": "c", "final": True, "home": "KC", "away": "SF", "score": [9, 3]}]
        self.assertEqual(refresh.week_moves(start, games, "GB"), [
            {"winner": "GB", "loser": "CHI", "change": 0.2},
            {"winner": "SEA", "loser": "LAR", "change": -0.03}])

    def test_week_start_is_kept_until_the_week_ends(self):
        before = {"throughWeek": 15, "start": {"week": 16, "odds": 0.17, "games": []}}
        midweek = {"throughWeek": 15, "odds": 0.35, "games": []}
        after = {"throughWeek": 16, "odds": 0.33, "games": [{"week": 17}, {"week": 18}]}
        self.assertEqual(refresh.week_start(before, midweek), before["start"])
        self.assertEqual(refresh.week_start(before, after),
                         {"week": 17, "odds": 0.33, "games": [{"week": 17}]})

    def test_bad_data_is_refused(self):
        with self.assertRaises(SystemExit):
            refresh.check([{"id": "1", "home": "GB", "away": "CHI"}], SEASON)


if __name__ == "__main__":
    unittest.main()
