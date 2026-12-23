# Packers playoff tracker: build plan

Written December 22, 2026. Built one step at a time, with a review after each.

## What we're making

A public web page, designed for a phone first, that shows the Packers' playoff odds, why they moved, and which games matter. It updates during live games and also covers team stats, Jordan Love and an honors watch.

## What's on the page, top to bottom

1. **The Cut.** One diagonal splits the screen. The gold area equals the playoff odds. A short headline says what the number means. A small mark shows last week's odds.
2. **This week.** The Packers' own game comes first, then any game that moves the odds by a point or more. If the rest barely matter, it says so.
3. **What if.** Every remaining game in the simulator, one week at a time. Tap a winner and the diagonal moves. Your odds sit beside the games on a computer, and in a slim bar at the bottom of the screen on a phone. One button resets it.
4. **How the odds have moved.** One point per week. It starts with two real points, 18.7% and 17.1%. Earlier weeks aren't invented.
5. **Jordan Love.** Yards, total touchdowns, touchdown passes, interceptions, completion percentage, yards per attempt, QBR and passer rating with league ranks, plus how close he is to career highs.
6. **The team, ranked.** Points, passing and rushing on offense. Points, passing and rushing allowed, plus takeaways, on defense. Turnover margin overall.
7. **Honors watch.** Love, McKinney, Watson, Golden, Evan Williams, and Parsons as a comeback story. Tap for details.

On a desktop, The Cut stays large and the sections below it sit in two columns.

If it gets crowded, Honors watch drops to three players first. Love stays.

## How it works, in plain English

**The simulator** plays out the rest of the season 160,000 times and saves the result of each one: who won every game, and whether the Packers got in.

**The page** downloads those saved seasons. To answer a question, it counts them:

- **Playoff odds:** the share of seasons where the Packers get in.
- **What if:** ignore the seasons that don't match your picks, then count again.
- **Live odds:** if the Packers are now 80% likely to win, seasons where they win count for more. Then count again.

So the phone never runs the simulator or the tiebreaker rules. There is one copy of those rules, in Python, which means fewer places for mistakes.

**Tested on December 22 with the real simulator:**

| Check | Result |
|---|---|
| Size of 160,000 saved seasons | About 316 KB to download |
| Packers at 80% live, page method | 28.5% |
| Same case, full simulator rerun | 28.8% |
| All nine Week 16 favorites win, page method | 6.5%, give or take 0.8 |
| Same case, full simulator rerun | 6.0% |
| All nine Week 16 underdogs win | Only 9 seasons match, too few to trust |

Because of that last row, the page says "rough estimate" when fewer than 1,000 seasons match your picks. If almost none match, it counts only the picks that change the odds most.

## Where the data comes from

| Data | Source | Updates |
|---|---|---|
| Scores, schedule, betting lines | ESPN's public feed | Automatic |
| Live win chance | ESPN's public feed | Automatic during games |
| Team and player stats | ESPN's public feed | Automatic, after games |
| Playoff odds and saved seasons | Our simulator, run by GitHub | Scheduled, after each game day |
| Pro Bowl vote, Pro Bowl and All-Pro picks | News and team sites | By hand |
| Injuries, resting starters | Not modeled | Only through betting lines |

**If something breaks:**

- If GitHub's job runs late, the page can still count finished games itself.
- If ESPN's feed is down, the page shows the last saved numbers and their date.
- If a game ends in a tie, the odds wait for the next simulator run, because ties aren't in the saved seasons.

ESPN's feed is unofficial. It could change without warning.

## Files

| File | Job |
|---|---|
| `season/2026.json` | Teams, divisions and the players we follow |
| `season/2026-history.json` | The odds saved each week |
| `season/2026-honors.json` | Pro Bowl and All-Pro facts, edited by hand |
| `engine/simulate.py` | Your simulator, with the season data taken out |
| `engine/refresh.py` | Gets new data, runs the simulator, writes the page's data |
| `engine/stats.py` | Gets team and player stats and works out the league ranks |
| `engine/tests/` | Checks on the simulator and the data |
| `site/index.html`, `site/style.css` | What is on the page, and how it looks |
| `site/app.js` | Loads the data and fills in the page |
| `site/cut.js` | Works out where the diagonal goes |
| `site/words.js` | Turns the numbers into sentences |
| `site/seasons.js` | Counts the saved seasons to answer "what if" and live questions |
| `site/live.js` | Follows games in progress |
| `site/stats.js` | Draws the Love, team and honors sections |
| `site/dom.js` | Small helpers for building the page |
| `site/icon.svg`, `site/icon.png` | The icon for the browser tab and your phone's home screen |
| `tests/` | Checks on the page |
| `site/data/` | What the scheduled job writes for the page to read |
| `.github/workflows/refresh.yml` | Tells GitHub when to run the job and publish |

Next season means a new `season/2027.json`, then checking that ESPN's feed and the playoff rules haven't changed.

## Simulator changes

- Take game results, records and the schedule from ESPN instead of typing them in.
- Update all 32 teams' records each week. Teams outside the race currently keep their Week 14 records. This doesn't change today's odds, but it could affect deep tiebreakers later.
- Include the Packers' own game in the rooting guide. It's currently skipped.
- Turn ESPN's betting lines into win chances. The current numbers came from a different feed, so the first new run may differ a little from 15.5%. We'll compare the two before switching.

## Build steps

Each step ends with a plain-English explanation and a stop for your OK.

1. **Engine.** Separate the season data and connect ESPN. *Done when:* it reproduces 15.5% from the old inputs, and we've seen what the new inputs change.
2. **The Cut and This week.** Build the phone screen using `emil-design-eng`. *Done when:* you like it on your phone-sized preview.
3. **What if and live odds.** *Done when:* the page matches full simulator reruns on several test cases, and a replayed game moves the odds correctly.
4. **Publish an early version.** *Done when:* it opens on your phone and the scheduled job has run once.
5. **Live test.** Texans at Eagles, Thursday, December 24, 8:15 PM ET. *Done when:* the page follows the game without errors.
6. **Odds history, Love, team and honors.** *Done when:* every number matches its source.
7. **Desktop and polish.** Desktop layout, then `unslop`, then `web-design-guidelines`. *Done when:* the guideline issues are fixed or you've agreed to leave them.

**The goal is to have steps 1 to 5 ready before Packers at Bears, Friday, December 25, 1 PM ET.** If time runs short, the stats wait and the live odds don't.

## What I need from you

- **A GitHub account**, before step 4. You sign in yourself. The page and code will be public.
- **Approval before anything is published.** Your personal email will stay out of the public history.
- **A thumbs up or changes** at the end of each step.

## Not included

- Team logos.
- Odds for playoff games or the Super Bowl.
- A made-up percentage for anyone's Pro Bowl or All-Pro chances.
- Alerts or notifications.
- Any season before 2026.
