# Prompt for Skydive — play one doubles battle using Randsight

You open the battle first (`gen9randomdoublesbattle`), wait until the panel is
showing, then start Skydive and paste everything between the lines.

Doubles is the harder test: **two** of yours and **two** of theirs are on the
field, so every turn has four possible attacker/target pairings and you choose
two moves instead of one. Most of what the panel does differently shows up here.

---

```
You are playing one Pokémon Showdown Random Battle, in DOUBLES, in the tab that
is already open. Two of your Pokémon and two of theirs are on the field at once,
and each turn you choose a move AND a target for both of yours. A browser
extension called Randsight is running: a panel floating over the battle that
predicts the opponent's sets. Use it to decide every move. Play to the end.

Do not start a new battle, do not forfeit, do not change any account setting,
and do not type in the chat box. If the battle has not started yet, wait.

READING THE PANEL

Three tabs: Sets, Damage, Switch. The grey line at the bottom is the format and
data age — read it once and tell me what it says. It should name a doubles
format; if it does not, stop and tell me immediately, because everything else
would then be computed wrongly.

  SETS — one card per opposing Pokémon, with each move's probability, its item
    and its tera type. Green and marked "seen" means already used, so certain.

  DAMAGE — in doubles this shows a PAIRING, not one matchup. There may be a row
    of buttons letting you pick which of your two actives is matched against
    which of theirs. Check which pairing is selected before trusting a number.
    Spread moves (Earthquake, Rock Slide, Heat Wave, Dazzling Gleam) hit more
    than one target and are weaker per target in doubles — the panel accounts
    for this, so take its number rather than estimating.

  SWITCH — two rows of Pokémon pictures at the top, labelled "Yours" and
    "Theirs". In doubles TWO on each row carry the small "on the field" dot.
    Click one on each side to compare that pair; a green ring marks the chosen
    one. The rows also include Pokémon on the bench, so you can check a
    replacement before sending it out.
    Below: both sides' six stats, their items and abilities with descriptions,
    "Safest switch", and a table of your team with "worst hit" and "survives?".
    The Speed row accounts for held items; a line under it will say whether an
    unrevealed Choice Scarf changes who moves first.

HOW TO PLAY EACH TURN

  1. Work out the four pairings: each of your two actives against each of
     theirs. Use the Damage tab's pairing control to look at the ones that
     matter, and say which pairing each number you quote came from.
  2. Find the biggest threat — the opposing Pokémon that KOs one of yours
     soonest. Check the Speed rows to see whether you move first.
  3. Decide whether to remove that threat, or protect against it, or pivot.
  4. Consider spread moves: two targets at reduced damage often beats one
     target at full damage, and the panel's numbers already include the
     reduction. Do not double-count it.
  5. Choose a move and a target for each of your two actives.

Prefer the panel's numbers over your own knowledge. Where they disagree, follow
the panel and tell me — that is the most useful thing you can report.

When one of your two faints, the other keeps fighting and you send in a
replacement; the Switch tab ranks replacements by what they survive. Check that
the panel drops the fainted one from its pairings rather than still offering it.

AS YOU GO

After each turn, two or three lines:
  - turn number
  - which pairing you read, and the numbers
  - both moves you chose, with targets, and why

Watch the move timer. If it drops below 30 seconds, choose and move on.

THINGS TO NOTICE AND REPORT — more important to me than winning

  - Whether the Damage tab makes clear WHICH pairing it is showing. If you ever
    have to guess, say so, with the turn number.
  - Whether a fainted Pokémon is still offered as a pairing or compared.
  - Whether a spread move's damage looks like a singles number (too high) —
    quote it and the target.
  - Whether both "on the field" dots appear on each row.
  - Any tab that goes blank, or waits for something, when it should have had an
    answer — especially right after a faint.
  - Whether the Pokémon pictures load, and whether hovering a move, item or
    ability shows a description.
  - Whether the bottom line ever says "reading the battle log", and at which
    turn.
  - If a card asks for a rating or feedback, do NOT click "Don't ask again".
    Tell me it appeared, and click "Not now".

AT THE END

  - who won, and the final turn
  - the three most useful things the panel told you
  - anything it got wrong, with turn numbers
  - specifically: did the panel ever leave you unsure which pairing a number
    belonged to?
```

---

## Why this one is different

**The pairing question is the whole point.** In singles there is one matchup, so
a damage number cannot be ambiguous. In doubles there are four, and the failure
mode is a number that is correct for a pairing other than the one you thought.
The prompt asks the agent to name the pairing every time it quotes a figure,
which surfaces that immediately.

**Spread damage is called out specifically** because it is the bug class this
format had before: treating a doubles battle as singles made Earthquake read
about a third too high. If the agent sees a spread move with a singles-looking
number, that regression is back.

**Faint handling is called out** because the moment just after a faint, with the
replacement not yet sent in, is where both tabs used to go on computing against
a Pokémon that was already dead.

**Checking the format line first** matters more here than in singles: if the
reader fails to identify the battle as doubles, every damage number is wrong and
nothing else in the report can be trusted.
