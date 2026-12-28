# Prompt for Skydive — play one singles battle using Randsight

You open the battle first (`gen9randombattle`), wait until the panel is showing,
then start Skydive and paste everything between the lines.

---

```
You are playing one Pokémon Showdown Random Battle, in singles, in the tab that
is already open. A browser extension called Randsight is running: a panel
floating over the battle that predicts the opponent's set. Use it to decide
every move. Play the battle to its end.

Do not start a new battle, do not forfeit, do not change any account setting,
and do not click anything in the chat box. If the battle has not started yet,
wait for it.

READING THE PANEL

It has three tabs across the top: Sets, Damage, Switch. Click a tab to change
it. The title bar says whose team is being predicted and the turn number. The
grey line at the very bottom is the format and the data age — read it once at
the start and tell me what it says.

  SETS — one card per opposing Pokémon.
    Each move has a percentage: how likely that Pokémon is to have it.
    A move drawn in green with "seen" has already been used, so it is certain.
    ITEM and TERA lines are the same idea for the held item and tera type.
    "3 UNKNOWN" means three of its four move slots are still unresolved.
    Click a card's header to open or close it.

  DAMAGE — the current matchup, both directions.
    "They hit you" lists their likely moves against your active, each with a
    damage range as a percentage of your HP and how likely they are to have it.
    Your own moves are listed with what they do to their active.
    A row marked KO means it kills. Percentages are of maximum HP.

  SWITCH — who to bring in, and a side-by-side comparison.
    At the top are two rows of Pokémon pictures, labelled "Yours" and "Theirs".
    Click any one to compare it against the other side's selection. A green
    ring marks the one being compared; a small dot marks who is on the field.
    Below that: both Pokémon's six stats, then their items and abilities with
    descriptions, then "Safest switch: X", then a table of your whole team
    with "worst hit" and "survives?" for each.
    Read the Speed row carefully — it accounts for held items, so it is the
    real answer about who moves first, and a line under it will say if an
    unrevealed Choice Scarf would change that.

HOW TO PLAY

Each turn, before choosing:
  1. Read DAMAGE. Can one of your moves KO their active? Can theirs KO you?
  2. Check the Speed row in SWITCH to see who moves first. This decides
     whether "I can KO them" or "they can KO me" happens first.
  3. If you lose the race and would be KO'd, look at "Safest switch" and the
     survives column, and pivot to something that lives.
  4. Otherwise pick the move with the best damage, preferring one that KOs.

Prefer the panel's numbers over your own knowledge of the game. If the panel
and your instinct disagree, follow the panel and say so in your report — that
disagreement is exactly what I want to know about.

When one of your Pokémon faints, the Switch tab is the one to use: it ranks
every replacement by what it survives.

AS YOU GO

After each turn, tell me in one or two lines:
  - the turn number
  - what the panel said (the specific numbers you used)
  - what you chose and why

Keep moving. Showdown has a move timer; do not spend so long reading that it
runs down. If the timer gets below 30 seconds, choose the best move you have
and carry on.

THINGS TO NOTICE AND REPORT, these matter to me more than winning

  - Any number that looks wrong, impossible, or contradicts another part of
    the panel.
  - Any tab that goes blank, or says it is waiting for something, at a moment
    when it should have had an answer.
  - Whether the Pokémon pictures in the Switch tab's two rows actually load.
  - Whether hovering a move, item or ability name shows a description.
  - Whether the bottom line ever says "reading the battle log" — tell me the
    turn if it appears.
  - If a card appears asking for a rating or feedback, do NOT click "Don't ask
    again". Tell me it appeared, and click "Not now".

AT THE END

Tell me:
  - who won and the final turn number
  - the three most useful things the panel told you
  - anything it got wrong, with the turn number
  - anything that looked broken, unclear, or badly worded
```

---

## Why it is written this way

**It is told what the numbers mean, not just where to click.** An agent that
knows "percentages are of maximum HP" and "Speed accounts for the item" uses the
panel correctly; one that only knows which tab to open guesses.

**It is told to follow the panel over its own judgement, and to flag the
disagreement.** Those disagreements are the useful output — either the model is
wrong, which is fine, or the panel is, which I want to know.

**Noticing is ranked above winning.** A won battle with no observations is worth
less than a lost one that finds a blank tab.

**The timer is called out.** An agent reading carefully will lose on time
otherwise, and a timeout loss tells you nothing about the extension.
