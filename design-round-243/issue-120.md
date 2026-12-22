## Design picks from #243, sitting 1

Patrick picked these on 22 Dec 2026, on fake data. Rules stay in #214. The Resolved message comes in sitting 2.

### The Channel bar for a non-member: side by side

- Right side, in order: member count, **+ New Thread** (primary), **Join** (outline), **Settings** (outline), 8px between the buttons.
- A member's bar doesn't change. After joining, Join goes and the rest stays in place.
- **Phone:** the buttons take a row of their own. + New Thread fills it, then Join, then Settings as an icon. All are 40px tall.
- When the bar is narrow, the buttons wrap under the name. A name too long for its own line is cut with an ellipsis.

### The Shared Threads screen: slim rows

- Title, then the controls on their own line: **Status**, **Channel**, **Sort**. They're the same small menu buttons as a Channel's Thread list.
- Rows are the Pings row's card: 9px of padding above and below, 6px between cards.
  - First line: the title, cut to one line (two on a phone), then **@You** when the viewer is Mentioned.
  - Second line: Channel, number of Thread Responses, and time. The time is the one the list is sorted by. On a phone the Channel has its own line.
  - Right: a Ping Pink "2 new" when there's a Ping, or the **Resolved** tag on a Resolved thread, whose card is flat with a muted title. A Ping wins if there's both.
- No preview, author, reactions, Save or Mark read on the row.
- Empty: "No Shared Threads", with a line that says why (nothing shared, or nothing matches the filters).

### The sidebar entry: people icon and a quiet count

- "Shared Threads" under Saved, with lucide's `UsersRound`.
- On the right, the number of **Open** Threads shared with you, in plain 12px muted sidebar text with no pill, so it can't be mistaken for the pink Ping count. Decide in the build whether 0 is hidden, as it is for Pings.

### Removing yourself

- It's in the panel that opens from the avatars in the Thread header. Your own row comes first, reads "You", and has an outline **Remove me** button. It acts at once, with no confirmation.
- This ticket needs only your own avatar and row. #133 adds everyone else and the add box to the same panel.
