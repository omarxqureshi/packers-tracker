# Packers playoff tracker

**[See it live](https://omarxqureshi.github.io/packers-tracker/)**

![The top of the page: the Packers' record, what they need this week, and their chance to make the playoffs](docs/screenshot.png)

Built with JavaScript and Python, with help from Claude Code.

A web page that shows the Green Bay Packers' playoff odds, why they moved, and who to root for this week. During games, the odds update live.

This is a fan project. It isn't connected to the Packers, the NFL or ESPN.

## How it works

1. `engine/refresh.py` gets scores and betting lines from ESPN's public feed.
2. `engine/simulate.py` plays out the rest of the season 160,000 times, using the NFL's tiebreaker rules.
3. `engine/stats.py` gets team and player stats and works out where they rank.
4. The page in `site/` counts those saved seasons to show the odds, answer "what if" picks and follow live games.

GitHub runs steps 1 to 3 on a schedule, set in `.github/workflows/refresh.yml`.

## Run it yourself

You need Python 3.9 or later. There's nothing to install.

    python3 engine/refresh.py
    python3 -m http.server 4173 --directory site

Then open http://localhost:4173.

## Run the checks

    python3 -m unittest discover engine/tests
    node --test

## What it can't do

- Tied games aren't simulated. A real tie counts once the odds are next refreshed.
- Injuries and resting starters only count as far as betting lines reflect them.
- ESPN's feed is unofficial and could change without warning.
- If a tie between teams gets past strength of schedule, a coin flip settles it.
