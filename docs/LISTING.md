# Chrome Web Store listing — paste-ready copy

Everything below is written to be pasted into the developer dashboard as-is.
Where a field has a hard character limit, the count is given and the text is
inside it.

---

## Name (45 char limit)

```
Randsight
```

`13/45`. Leaving it short on purpose — the store appends nothing, and a name
padded out with keywords ("Randsight — Pokémon Showdown Random Battle Set
Predictor") reads as SEO rather than as a product.

---

## Short description (132 char limit)

```
Live set prediction for Pokémon Showdown Random Battles: what the opponent is probably running, and what it does to you.
```

`119/132`.

Alternatives if you want a different emphasis:

```
Predicts the opposing Pokémon's moves, item and Tera in Random Battles — and updates every time they reveal something.
```
`117/132`

```
A Random Battle overlay that keeps a running estimate of the opposing team, with damage numbers and switch advice.
```
`113/132`

---

## Detailed description

```
Know what the other team is holding before it costs you the game.

Randsight reads your Pokémon Showdown Random Battle and keeps a live estimate of the opponent's sets, tightening it every time they reveal a move, an item or a Tera. It is not a static lookup: Random Battles pick a role, draw moves to fit it, then choose an item from those moves, so what you have already seen changes what is still possible. The tool everyone else uses shows the same percentages every game. Randsight models the battle in front of you.

WHAT YOU GET
• SETS — every move they could still have, with real odds. Seen moves lock in; the rest carry probabilities that move as the battle does.
• DAMAGE — do I survive, and do I kill? Both directions, weighted across every item and ability they might hold, plus who moves first.
• SWITCH — your active against theirs: six stats side by side, both type lines, and three lines that settle it — hit them with, watch out for, will not work. Below it, your whole bench ranked by what survives.
• AFTER THE BATTLE — the panel becomes your record: opponent, turns, rating change, replay link, your last fifty games. Kept on your machine.
• Seven themes and a resizable panel that stays out of the game's way.

NEW IN 1.8
• The side-by-side compare
• The post-battle record
• Seven themes
• Correct results — losses and forfeits are no longer reported as ties

PROVEN, NOT CLAIMED
• Names their item 88 times in 100, where the standard method manages 84.7
• Damage lands inside Showdown's own engine 96 times in 100

Every Random Battle format, gen 1 through 9. No account, no telemetry, no ads, no server — nothing about your battle leaves your machine.
```

---

## Category

**Primary:** Entertainment

Not "Productivity" — a reviewer who opens it sees a game overlay, and a
mismatched category invites a closer look for the wrong reason.

## Language

English (United States)

---

## Single purpose (required field)

Reviewers reject vague answers here. This one is narrow and matches what the
code actually does:

```
Randsight has one purpose: to provide live decision-support information for
Pokémon Showdown Random Battles. On play.pokemonshowdown.com, it reads the
current battle state and displays an overlay containing predicted opposing
sets, damage estimates, Speed comparisons, and switch guidance. It does not
automate gameplay, send battle commands, or operate on unrelated websites.
```

---

## Permission justifications

### `storage`

```
Used to remember the overlay's position, size, theme, selected tab, expanded
cards, enabled state, and selected team side. It also caches public set-data
files and stores the completed-battle counter and preferences used by the
occasional feedback prompt, including whether the user selected “Don't ask
again.” A limited list of recently counted battle room identifiers prevents a
completed battle from being counted twice. All of it stays in
chrome.storage.local on the user's own machine and is never sent to the
developer.
```

### Host access

Two separate things a reviewer will ask about, and they must not be conflated —
the manifest declares `host_permissions` for the two data hosts, and separately
declares content-script matches for the two Showdown hosts.

```
The extension does two distinct things with hosts, and asks for the narrowest
access that allows each.

Content scripts are declared statically in the manifest for exactly two hosts,
play.pokemonshowdown.com and replay.pokemonshowdown.com, because the extension's
entire function is to draw an overlay on the page where the battle happens. They
cannot be extended to any other site at runtime. No tabs permission is requested
and the extension cannot see any other tab. On those two pages it reads the
battle state the page already holds and writes only its own overlay element.

host_permissions are declared for two hosts and nothing else: data.pkmn.cc and
raw.githubusercontent.com/pkmn/randbats. These are the two locations of the
public random-battle set-data files the prediction is built from. They are
fetched as JSON, parsed with JSON.parse, and never executed. No user data is
sent with those requests; they are plain GETs for static public files.
```

### Remote code

```
None. All code is contained in the package. The extension fetches two kinds of
remote resource, both of which are data and neither of which is executed: JSON
set-data files from data.pkmn.cc (parsed with JSON.parse) and PNG sprite images
from play.pokemonshowdown.com (used only as a CSS background). The damage
calculator is a vendored, unminified copy of @smogon/calc included in the
package.
```

---

## Data usage disclosures

No selected data category is transmitted to or accessible by the developer.
The extension processes battle-page content and player display names locally,
and stores only the local settings and counters described in the privacy policy.
Complete the dashboard's data-category questions consistently with Google's
current guidance for locally processed data.

Certifications to tick:

- [x] I do not sell or transfer user data to third parties, outside of approved use cases
- [x] I do not use or transfer user data for purposes unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

---

## Screenshots

Five 1280x800 images, which is the maximum the store takes. Order matters: the
first is also the search-results thumbnail, and the panel's own text is
illegible at that size, so each headline carries the slide.

| # | File | Carries |
|---|---|---|
| 1 | `store/1-sets.png` | What it does. Leads because a stranger meets this one first |
| 2 | `store/2-compare.png` | The comparison, the strongest single screen |
| 3 | `store/3-proof.png` | The numbers. No screenshot: nothing in a picture of the panel answers "why this and not the two already in the store" |
| 4 | `store/4-damage.png` | Real damage, both directions |
| 5 | `store/5-record-and-themes.png` | The post-battle record and the seven themes |

Captions carry no hyphen or dash, are one paragraph each, and are written in
the first person. Three slides mark a feature with a thin red circle.

**Keep in mind when regenerating:** the Pokémon icons in these shots are not
the ones a player sees. Each slot prefers an offset into Showdown's
`pokemonicons-sheet.png`, which is served from their CDN and is in no
repository, so the capture falls back to a single substitute sprite source.
In production the real sheet loads.

---

## URLs

| Field | Value |
|---|---|
| Homepage | `https://nabilcodhu7360.github.io/randsight/` |
| Privacy policy | `https://nabilcodhu7360.github.io/randsight/privacy.html` |
| Support | `https://github.com/NabilcodHu7360/randsight/issues` |

Both github.io URLs need GitHub Pages switched on (Settings → Pages → `main`,
folder `/docs`). The privacy field is required and the form will not submit
without a URL that actually resolves.

---

## Before you hit submit

- [ ] Privacy policy actually reachable at the URL you entered — open it
- [ ] The zip is the one from `npm run package` (~0.74 MB, 46 files), not a
      hand-made one and not `randsight-repo.zip`
- [ ] `LICENSE` and `THIRD-PARTY-LICENSES.txt` are inside the zip (they are,
      and `load.test.js` asserts it)
