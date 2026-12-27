# The feedback form

The popup and the in-panel card both link here. Create it at
[forms.google.com](https://forms.google.com), then paste four values into
`src/feedback.js` (see "Wiring it up" at the bottom).

To have Skydive build it for you, use **[SKYDIVE-FORM-PROMPT.md](SKYDIVE-FORM-PROMPT.md)**
— same questions and settings, written as instructions to drive the Forms UI.

**There is no fallback.** Reports go to the form or nowhere: a player who clicks
"Report a problem" should not land somewhere that wants a GitHub account. Until
`formId` is real, both report controls are hidden — in the popup and in the
card — exactly as the rate control hides when there is no listing to review.

---

## Settings to change first

- **Collect email addresses: OFF.** On by default for some Workspace accounts.
  A bug report should not cost someone their address, and you do not need it to
  fix anything. If you want to be able to reply, ask for it as an optional
  question instead (last question below).
- **Limit to 1 response: OFF.** People hit more than one bug.
- **Require sign-in: OFF**, unless you add the screenshot question — file upload
  forces a Google sign-in, which is why it is marked optional below.

---

## Section 1 — what kind

**1. What kind of report is this?** · multiple choice · required · *pre-filled*

- Bug
- Feature request
- The numbers looked wrong
- Something else

> Set this question to **"Go to section based on answer"**:
> Bug and "numbers looked wrong" → Section 2. Feature request and Something
> else → Section 3.

**2. Randsight version** · short answer · *pre-filled*

> Help text: "Filled in automatically. Leave it as it is."

**3. Battle format** · short answer · optional · *pre-filled where known*

> Help text: "Like gen9randombattle. Filled in automatically when Randsight
> knows it."

---

## Section 2 — a bug

**4. What happened?** · paragraph · required

> Help text: "What you saw, in your own words. 'Switch tab was blank after my
> Pokémon fainted' is a perfect bug report."

**5. What did you expect instead?** · paragraph · optional

**6. Which part of the panel?** · checkboxes · optional

- Sets
- Damage
- Switch / Compare
- The picker row of Pokémon
- The popup
- Moving or resizing the panel
- Not sure

**7. How often does it happen?** · multiple choice · optional

- Every time
- Sometimes
- It happened once

**8. Replay link** · short answer · optional

> Help text: "The single most useful thing you can give us — it lets the exact
> battle be replayed. Showdown's 'Upload and share replay' button makes one.
> Note that a replay shows both players' usernames, so skip this if you would
> rather not share that."

**9. Browser and operating system** · short answer · optional

> Help text: "Like 'Chrome 140 on Windows 11'. chrome://version has it."

**10. Screenshot** · file upload · optional

> Only add this if you are willing to require a Google sign-in — file upload
> forces one. If you would rather not, delete this question and ask people to
> put a link in the last box instead.

---

## Section 3 — a feature request

**11. What would you like it to do?** · paragraph · required

**12. What are you trying to work out when you'd use it?** · paragraph · optional

> Help text: "The decision you are stuck on matters more than the feature.
> 'I can never tell whether to stay in or pivot' tells us more than 'add a
> button'."

**13. Does another extension already do this?** · short answer · optional

> Help text: "Not a problem if so — it helps to see how it is usually solved."

---

## Both sections end here

**14. Anything else?** · paragraph · optional

**15. Email, if you want a reply** · short answer · optional

> Help text: "Entirely optional. Only used to reply to this report."

---

## Wiring it up

1. In the form, open **⋮ → Get pre-filled link**.
2. Put anything in **Kind**, **Version** and **Battle format**. Submit.
3. Copy the link it gives you. It looks like:

```
https://docs.google.com/forms/d/e/1FAIpQLSdXXXXXXXX/viewform?usp=pp_url
  &entry.111111=Bug&entry.222222=1.9.0&entry.333333=gen9randombattle
```

4. Paste the four values into `CFG` in `src/feedback.js`:

```js
var CFG = {
  formId: '1FAIpQLSdXXXXXXXX',        // between /d/e/ and /viewform
  kindField: 'entry.111111',
  versionField: 'entry.222222',
  formatField: 'entry.333333',
  site: 'https://nabilcodhu7360.github.io/randsight/',
  storeId: ''
};
```

One file, one paste — the popup and the in-panel card both read it, so there is
no second copy to forget. Nothing else needs editing, and the extension's
permissions do not change: these are links, and `<a href>` needs no permission
at all.

---

## The third link

"Rate the extension" is not configured here and needs nothing pasted. A
published extension's `chrome.runtime.id` **is** its Web Store listing id, so
the link builds itself.

It also hides itself when it cannot build a real one. An extension installed
from the store has `update_url` in the manifest Chrome hands back; an unpacked
build does not. So while you are loading the zip yourself the link is absent,
and for real users it points at your listing's reviews page. A "Rate the
extension" link that 404s is worse than no link.

If you ever need to override it — a second listing, say — set `storeId` in the
same `FEEDBACK` block.

## What the extension does and does not do

It opens a URL in a new tab. That is all.

It does not POST anything, does not batch reports, does not send anything on a
timer, and does not read the form's response. Nothing reaches Google unless the
person fills the form in and presses send themselves — and at that point they
are on Google's page, looking at it, having chosen to.

The three pre-filled values are the version, the kind of report, and the last
battle format seen. No username, no team, no battle log, no identifier. The
version and kind come from the extension; the format is the one thing that makes
a set-data bug reproducible and is already on screen in the footer.

This is also why it is a Google Form rather than an in-panel form that submits
for you: a form Randsight posted to would mean a new host permission, a new
network path, and a privacy policy that has to explain both. A link needs none
of that, and the person can see exactly what they are sending before it goes.
