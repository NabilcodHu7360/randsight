# Prompt for Skydive — play a battle and test the extension at the same time

For Randsight **1.9.2**. Works for singles or doubles; it says where the two
differ.

This replaces the plain "play a battle" prompts when you want evidence rather
than a demo. Your last two runs found real bugs, and the first half of this is
written to confirm the fixes and re-check the ones still open.

Open the battle yourself, wait for the panel, then start Skydive and paste.

---

```
You are playing one Pokémon Showdown Random Battle in the tab that is already
open, AND testing the extension that is running on it — Randsight, the panel
floating over the battle. Play properly, using the panel to decide, and collect
evidence as you go.

Do not start a new battle, do not forfeit, do not change account settings, do
not type in chat.

HOW TO READ THE PANEL

Three tabs: Sets, Damage, Switch.
  Sets   — one card per opposing Pokémon. Each move has a probability. Green
           and marked "seen" means already used, so certain. ITEM and TERA are
           the same idea.
  Damage — the current matchup both ways. Damage ranges are percentages of
           maximum HP. A row marked KO kills. In doubles this shows ONE
           pairing; check which before trusting a number.
  Switch — two rows of Pokémon pictures at the top ("Yours" / "Theirs"); click
           one on each side to compare them. Below: both sides' six stats,
           their items and abilities with descriptions, "Safest switch: X", and
           a table of your team with "worst hit" and "survives?".
           The Speed row accounts for held items, so it is the real answer
           about who moves first.

PLAY

Each turn: read Damage, check the Speed row for who moves first, and either
take the best attack or pivot to something the survives column says lives.
Follow the panel over your own judgement, and say when you disagreed.

Keep an eye on the move timer. Below 30 seconds, choose and move on.

=====================================================================
PART ONE — CONFIRM FIVE THINGS THAT WERE JUST FIXED
Report each as CONFIRMED, STILL BROKEN, or NOT SEEN.
=====================================================================

1. THE RESULT LINE. At the end, the panel should say "You won", or "You lost"
   naming the winner, or "It was a tie". Until now it said "It was a tie" for
   every finished battle, including losses and forfeits.
   -> Quote the exact words the panel shows, and say who actually won.

2. WHEN THEIR POKÉMON FAINTS, before they send the next one in: the Switch tab
   should keep YOUR Pokémon's data on screen — name, types, six stats, item and
   ability — with "waiting for their next" on the right, and a note saying how
   many they have left. It used to go blank.
   -> Screenshot or describe it the first time it happens.

3. WHEN YOUR POKÉMON FAINTS: the Damage tab should say "<name> fainted. Send
   one in and the matchup comes back", and the Switch tab should already be
   showing the replacement it recommends — not the Pokémon that just died.
   -> Say which Pokémon it suggested and whether that was sensible.

4. A FAINTED POKÉMON must never appear as a live matchup. Watch the Damage tab
   in the turn right after any faint, on either side.
   -> Report any instance of a dead Pokémon still being compared or attacked.

5. THE FEEDBACK LINKS. Open the extension's toolbar popup once, mid-battle.
   It should list "Report a problem", "Request a feature", and — only if this
   copy came from the Chrome Web Store — "Rate the extension". There should be
   NO line of small print under them.
   -> Say which links you see. Do not click them.

=====================================================================
PART TWO — FOUR BUGS STILL OPEN. These are the priority.
Numbers, not impressions: quote predicted range vs what actually happened.
=====================================================================

6. MULTI-HIT MOVES ARE UNDER-PREDICTED.
   Last run: Scale Shot predicted 57–68%, actually dealt about 100% over five
   hits. Population Bomb behaved similarly.
   -> Any move that hits more than once (Scale Shot, Population Bomb, Bullet
      Seed, Rock Blast, Icicle Spear, Triple Axel, Dragon Darts, Tail Slap,
      Arm Thrust, Double Hit): write down the panel's predicted range BEFORE
      it is used, then the actual damage and the number of hits. Both
      directions, yours and theirs.

7. BOOSTS MISSING FROM THE BENCH VIEW.
   Last run: a Rayquaza that had raised its stats showed Speed 179 in one view
   and 268, then 358, in another.
   -> After any stat change (Dragon Dance, Swords Dance, Calm Mind, Intimidate,
      a drop from Close Combat), compare the Speed and Attack figures shown
      when that Pokémon is the ACTIVE selection against the figures shown when
      it is selected from the row but not out. Quote both.

8. A REMOVED ITEM STILL COUNTED.
   Last run: Knock Off removed Heavy-Duty Boots, Sets noted it, and Damage went
   on predicting as if the item were still held.
   -> If an item is removed (Knock Off, Trick, Corrosive Gas, consumed berry or
      Focus Sash), check whether the Damage tab's numbers change afterwards,
      and whether the item still appears in the Switch tab's kit list.

9. "SAFEST SWITCH" CONTRADICTING THE DAMAGE TAB.
   Last run: Kingdra was called safest and "survives" at 78%, then was KO'd by
   Moonblast. Furret showed "survives" at 46% while Damage said Fire Blast
   46–55% could kill it.
   -> Each time you look at Switch, pick the Pokémon it calls safest, then open
      Damage and check their strongest move against that Pokémon. If the two
      disagree, record both numbers and the turn.

=====================================================================
PART THREE — anything else
=====================================================================

  - Any tooltip that is clipped or cut off (an ability tooltip was clipped last
    run; move tooltips were fine).
  - Any tab blank or waiting when it should have an answer.
  - Whether the bottom line ever says "reading the battle log", and at which
    turn. It should not during a normal battle.
  - If a card appears asking for a rating, do NOT click "Don't ask again".
    Click "Not now" and tell me what it offered.

REPORT FORMAT

  Part one: the five items, each CONFIRMED / STILL BROKEN / NOT SEEN, with the
            exact wording you saw.
  Part two: a line per observation — turn, move or Pokémon, predicted, actual.
            If you saw none of a given bug, say "not seen this battle" rather
            than leaving it out.
  Part three: anything else, and who won on what turn.

Predicted-versus-actual numbers are the whole point. A report saying "damage
seemed about right" is worth nothing; "T6 Icicle Spear predicted 13–16%, dealt
31% over four hits" is worth the battle.
```

---

## Why it is split this way

**Part one is cheap and binary.** Five things either work or do not, and each
has a known previous failure, so "it said it was a tie again" is unambiguous.

**Part two is where the value is.** All four are bugs your last two runs
surfaced, with the exact figures from those runs quoted so the agent knows what
a hit looks like. Three of the four — multi-hit, stale items, safest-switch
disagreeing with Damage — are errors in the direction that costs you the
battle: they make something look survivable when it is not.

**It is told to say "not seen this battle".** A silent omission is
indistinguishable from a pass, and across several runs that difference is what
tells you whether a bug is fixed or merely rare.
