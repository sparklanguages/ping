## Design picks from #243, sitting 2

Patrick picked these on 22 Dec 2026, on fake data. Rules stay in #214.

### The Mention dialog: a question

- **One person:** "Add Núria Costa to this Thread?", with one sentence saying what adding does and what happens otherwise. The buttons are the choice: **Cancel** (ghost, on the left), **Send without adding** (outline), **Add and send** (primary).
- **Several people:** "Add them to this Thread?", then a row for each person with a checkbox, avatar and name, all ticked at first. The whole row is clickable.
  - The primary button counts them: "Add 3 and send". With nobody ticked it reads "Send without adding".
  - Cancel is an outline button beside it.
  - After about seven people the list scrolls, with the last row cut in half to show there's more.
- It opens with focus on the primary button.
- The mock-up only shows sending a Thread Response. Starting a Thread and saving an edit need their own verb in place of "send".
- **Phone:** the buttons stack at full width, primary first.

### The icon after a Mention: a pill

- The name and icon share one muted, fully rounded pill, with the name in the normal text colour. Other Mentions stay blue text with no pill.
- The whole pill is the button, not only the icon, so it's easier to tap.
- **Hover:** the tooltip "Not in this Channel or Thread".
- **Click, if you can add people:** a 288px card with their avatar and name, "Not in this Channel or Thread", and an outline **Add to this Thread** at full width. It acts at once: the pill turns into a normal Mention and their avatar joins the header.
- **If you can't add people:** the tooltip only. Its icon is lucide's `UserRoundX`; for people who can add, it's `UserRoundPlus`. A phone has no hover, so a tap has to show the tooltip there.

### Add me to this Thread: the box

- It stands where the composer goes: an outlined box, 16px of padding, everything centred. "Want to respond?" in bold, "You’ll get this Thread’s Pings without joining Teaching." under it, then a primary **Add me to this Thread**.
- One click puts the composer in its place, and your avatar joins the header.
- **On a Resolved thread:** the muted Resolved box from #120, with an outline **Add me to this Thread**. After that it offers Reopen, because anyone the Thread is shared with can reopen it.
- Someone who can't respond can't add people either, so the header has no "Share Thread" button for them.
- **Phone:** the button is full width and 40px tall.
