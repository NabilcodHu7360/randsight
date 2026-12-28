# Prompt for Skydive — pull stills out of the two battle recordings

Point it at the folder holding the two videos, then paste the block below.
What comes back is a zip of PNGs to hand over for the store and site images.

The important part is the **selection**: a frame every N seconds gives mostly
useless pictures — mid-animation, mid-scroll, panel half-redrawn. What is wanted
is a small number of frames where the panel is saying something worth reading.

---

```
I have two screen recordings of a Pokémon Showdown battle with a browser
extension called Randsight visible — a panel floating over the battle showing
predictions. Extract still frames from them and give me back a zip.

WHERE
  Videos: <PUT THE FOLDER PATH HERE>
  Work in a new folder next to them called randsight-frames/

WHAT TO PRODUCE
  Full-resolution PNG stills. Do not scale, crop or compress them — I will crop
  them myself, and a resized screenshot cannot be un-resized.

  randsight-frames/
    sweep/      one frame every 2 seconds through each video
    picked/     the good ones, chosen as described below
    contact.png a single contact sheet of everything in picked/, labelled with
                each file's name so I can refer to them

  Name every file: <video>-<minutes>m<seconds>s.png
  Example: battle1-03m12s.png

HOW TO CHOOSE THE ONES IN picked/
Go through the sweep and keep a frame only when ALL of these are true:
  - the Randsight panel is fully drawn — no half-painted rows, no bars caught
    mid-animation, no tooltip fading
  - the text is sharp, not mid-scroll
  - the panel is not overlapped by a cursor, a menu, or a browser popup

Then, among those, keep the ones that show something worth looking at. Aim for
about 12 to 20 in total across both videos, covering as many of these as the
footage actually contains:
  - the Sets tab with several moves listed and a percentage visible
  - a move marked "seen" in green next to unrevealed ones
  - the Damage tab showing a damage range
  - a row marked KO
  - the Switch tab showing the two rows of Pokémon pictures at the top
  - the Switch tab's side-by-side stat comparison
  - an item or ability with its description text visible
  - a hover tooltip, if one is open in any frame
  - the moment just after a Pokémon faints
  - the panel in a doubles battle, if either video is doubles

If the footage does not contain one of these, say so — do not substitute a
near-miss and do not tell me it is there when it is not.

ALSO TELL ME
  - each video's resolution, frame rate and duration
  - how many frames the sweep produced and how many you kept
  - which items in the list above you could NOT find a clean frame for
  - any frame where the panel looks wrong, broken, or clipped — I want those
    even though they are not usable as pictures. Put them in a third folder
    called suspect/ and list them.

FINALLY
  Zip randsight-frames/ (all three folders and the contact sheet) as
  randsight-frames.zip in the same place, and tell me the full path and the
  size of the file.

Do not upload the videos or the frames anywhere. Do not post them. Everything
stays on this machine.
```

---

## Notes

**Why full resolution.** These become Chrome Web Store screenshots, which want
1280×800, and site images. Cropping down from a full-resolution still is fine;
scaling a small one up is not, and a JPEG-compressed intermediate shows
artefacts around the panel's thin lines and small text.

**Why a sweep *and* a picked set.** The sweep is cheap and means nothing is
lost if the picking misjudges. The picked set is what gets looked at. The
contact sheet exists so a specific frame can be named rather than described.

**Why `suspect/`.** A frame showing the panel broken is worth more than a
pretty one — it is a bug report with a timestamp. Asking for them separately
stops them being quietly discarded for not being pretty.

**Why the explicit "say so if it is not there".** The list is what *should* be
coverable; footage from two battles may not contain all of it. A gap named is
useful; a near-miss presented as a match wastes a round trip and may end up in
a store listing showing the wrong thing.
