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
Randsight is a live set-prediction and damage-calculation overlay for Pokémon Showdown Random Battles.

During a battle, Randsight analyzes revealed moves, items, abilities, Tera types, and other battle events to estimate what each opposing Pokémon may still be carrying. Its predictions update as new information appears, helping you make better-informed decisions without pretending that uncertain outcomes are guaranteed.

Key features:

• Live predictions for possible moves, items, abilities, roles, Tera types, and Speed
• Damage calculations for the current matchup in both directions
• Threat rankings that consider both potential damage and the likelihood of each move
• A side-by-side comparison of your active Pokémon and theirs — six stats, both type lines, items and abilities, and the type matchups that decide it
• Switch suggestions based on survivability and Speed
• A post-battle record of each game — opponent, turns, rating change, and replay link — kept on your device
• Tracking for Terastallization, Choice-item locks, consumed items, revealed abilities, and remaining PP
• Support for multiple Random Battle generations and formats
• Seven themes and a resizable panel
• Clear labels whenever results are approximate or depend on unknown information

Randsight does not play the game for you. It never selects moves, controls battles, or interacts with Pokémon Showdown's connection. It only reads the battle information displayed in your browser and presents its analysis in an overlay.

Privacy is kept simple: Randsight has no accounts, analytics, telemetry, or advertising. Its settings remain on your device. The extension only retrieves public Random Battle data and Pokémon sprite images required for its features.

Randsight is source-available, released under the PolyForm Strict License 1.0.0. It is not affiliated with Pokémon Showdown, Smogon, Nintendo, The Pokémon Company, or Game Freak.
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
