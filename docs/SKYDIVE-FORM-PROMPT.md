# Prompt for Skydive — build the feedback form

Open <https://docs.google.com/forms> signed in as the account that should own
the form, then paste everything between the lines below.

When it finishes it must give you back four values. Those go into `FEEDBACK` in
`src/feedback.js`, and the report links appear the moment they are real.

---

```
Build a Google Form for a Chrome extension's bug reports and feature requests.
Work in the Google Forms UI on this page. Do not use any API.

TITLE
  Randsight — feedback

DESCRIPTION
  Bug reports and feature requests for Randsight, the Random Battle set
  prediction extension for Pokémon Showdown. Nothing here is required except
  the first question and the description of what happened.

SETTINGS — do these FIRST, before adding questions
  Open Settings (the gear icon):
  - "Collect email addresses": set to DO NOT COLLECT. If it is already on,
    turn it off. This matters: a bug report must not cost someone their
    email address.
  - "Limit to 1 response": OFF. People hit more than one bug.
  - "Edit after submit": ON.
  - "View results summary": OFF.
  - Under Presentation: "Show progress bar" ON, "Shuffle question order" OFF.
  - Confirmation message: "Thank you — this goes straight to the developer."
  Do NOT turn on "Restrict to users in your organisation" or any sign-in
  requirement. Players must be able to submit without a Google account.

QUESTIONS
Create exactly these, in this order, with these types. "Required" means set
the Required toggle on; everything else stays optional.

Section 1 (the default first section)

1. Title: "What kind of report is this?"
   Type: Multiple choice. Required.
   Options, in order:
     Bug
     Feature request
     The numbers looked wrong
     Something else
   Then open the question's ⋮ menu and choose "Go to section based on answer".
   Route:  Bug -> Section 2
           Feature request -> Section 3
           The numbers looked wrong -> Section 2
           Something else -> Section 3

2. Title: "Randsight version"
   Type: Short answer. Not required.
   Description: "Filled in automatically. Leave it as it is."

3. Title: "Battle format"
   Type: Short answer. Not required.
   Description: "Like gen9randombattle. Filled in automatically when Randsight
   knows it."

Now add a new section. Title it "What happened". This is Section 2.

4. Title: "What happened?"
   Type: Paragraph. Required.
   Description: "What you saw, in your own words. 'Switch tab was blank after
   my Pokémon fainted' is a perfect bug report."

5. Title: "What did you expect instead?"
   Type: Paragraph. Not required.

6. Title: "Which part of the panel?"
   Type: Checkboxes. Not required.
   Options, in order:
     Sets
     Damage
     Switch / Compare
     The picker row of Pokémon
     The popup
     Moving or resizing the panel
     Not sure

7. Title: "How often does it happen?"
   Type: Multiple choice. Not required.
   Options: Every time / Sometimes / It happened once

8. Title: "Replay link"
   Type: Short answer. Not required.
   Description: "The most useful thing you can give us — it lets the exact
   battle be replayed. Showdown's 'Upload and share replay' button makes one.
   A replay shows both players' usernames, so skip this if you would rather
   not share that."

9. Title: "Browser and operating system"
   Type: Short answer. Not required.
   Description: "Like 'Chrome 140 on Windows 11'. chrome://version has it."

   Do NOT add a file-upload question. File upload forces every submitter to
   sign in to Google, which would shut out exactly the people we want to hear
   from.

   At the end of this section set "After section 2" to "Go to section 4".

Now add a new section. Title it "Your idea". This is Section 3.

10. Title: "What would you like it to do?"
    Type: Paragraph. Required.

11. Title: "What are you trying to work out when you'd use it?"
    Type: Paragraph. Not required.
    Description: "The decision you are stuck on matters more than the feature.
    'I can never tell whether to stay in or pivot' tells us more than 'add a
    button'."

12. Title: "Does another extension already do this?"
    Type: Short answer. Not required.
    Description: "Not a problem if so — it helps to see how it is usually
    solved."

Now add a new section. Title it "Anything else". This is Section 4. Both
earlier sections end here.

13. Title: "Anything else?"
    Type: Paragraph. Not required.

14. Title: "Email, if you want a reply"
    Type: Short answer. Not required.
    Description: "Entirely optional. Only used to reply to this report."

AFTER BUILDING — this is the part I actually need back
  a. Open the ⋮ menu (top right) and choose "Get pre-filled link".
  b. In the pre-filled view, type these exact values:
       "What kind of report is this?"  -> choose Bug
       "Randsight version"             -> type  VERSIONMARKER
       "Battle format"                 -> type  FORMATMARKER
     Leave every other field empty.
  c. Click "Get link", then "COPY LINK".
  d. Paste that whole URL back to me, unedited.
  e. Also paste the form's normal share link ("Send" -> link icon).

CHECKS before you finish
  - Settings: email collection is OFF. Say so explicitly in your reply.
  - The form can be opened in a logged-out/incognito window without asking
    anyone to sign in. Verify this and tell me the result.
  - Question 1 branches to the right sections.
  - There is no file-upload question anywhere.

Report back: the pre-filled URL, the share link, and the result of the three
checks. Do not submit a real response to the form.
```

---

## What to do with what it gives you

The pre-filled URL looks like this:

```
https://docs.google.com/forms/d/e/1FAIpQLSdXXXXXXXX/viewform?usp=pp_url
  &entry.111111=Bug&entry.222222=VERSIONMARKER&entry.333333=FORMATMARKER
```

Read four values out of it and put them in `src/feedback.js`:

```js
var CFG = {
  formId: '1FAIpQLSdXXXXXXXX',      // between /d/e/ and /viewform
  kindField: 'entry.111111',        // the one whose value is Bug
  versionField: 'entry.222222',     // the one whose value is VERSIONMARKER
  formatField: 'entry.333333',      // the one whose value is FORMATMARKER
  ...
};
```

The markers are there so the three `entry.` numbers can be told apart —
otherwise they are three identical-looking ids and it is easy to swap two.

That is the only edit. "Report a problem" and "Request a feature" appear in both
the popup and the in-panel card as soon as `formId` is real; until then they are
hidden rather than pointed anywhere else.
