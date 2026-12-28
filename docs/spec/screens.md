# Screens

Ping uses a channel-first layout modelled on Slack: prototype variant **B2** in `prototypes/ping-screens/index.html` on the throwaway branch [`prototype/ping-screens`](https://github.com/sparklanguages/ping/tree/prototype/ping-screens/prototypes/ping-screens). Open that file for the look; this page is the written contract. Variants A, B and C on the same branch are for reference only.

Product principles behind the layout: clearing Pings and working through Saved on a laptop takes as few steps as possible, and a Thread can be read and answered from a phone without effort.

## Laptop

### Top bar

- Dark, across the full width.
- A button on the left hides or shows the sidebar (also ⌘B or Ctrl+B, except while typing in a text field).
- The Ping logo (the mark and "Ping") is a link to Home, `/`. The Staging badge beside it is not part of the link.
- The search bar sits in the centre (see [Search](#search)).
- The Staff member's avatar sits on the right. It opens a menu with [User settings](#user-settings), the theme (System, Light or Dark, kept in this browser), sign-out, and for Admins the Admin screens.

The main area is a white panel inset on the dark chrome, with rounded corners. `DESIGN.md` has the visual system.

### Sidebar

Dark, on the left, from top to bottom:

1. **Pings**, with a badge counting the Threads that have a Ping for you, **Saved**, and **Shared Threads**, with a quiet count of the Open Threads shared with you (nothing at 0). Each opens a list in the main area, like Slack's Activity view.
2. The Staff member's own **Sections**, in their chosen order, then the default **Channels** section.
3. **+ New section**, **Browse channels** and **Create channel**.

Rules:

- The sidebar lists only Channels you're a member of, and never an Archived channel. Archived channels, and Public channels you haven't joined, are reached through search or [Browse channels](#browse-channels). This keeps the sidebar usable with hundreds of Channels.
- Archiving a Channel takes it out of every member's sidebar at once, from their Sections and the default Channels section. It's still reached through [Browse channels](#browse-channels), search, Pings, Saved or a link. Unarchiving puts it back in the Section it was in.
- A Channel with Pings shows in bold with a count.
- A Private channel shows a lock icon.
- Sections are personal: you create, name, reorder and collapse your own, and nobody else sees them. A collapsed Section still shows any of its Channels that have Pings.
- Channels move between Sections by drag and drop in the sidebar. Channels you haven't placed, including ones you've just joined, sit in the default Channels section.
- The Staff member can drag the sidebar's right edge to make it wider or narrower (200 to 420px), or focus the edge and use the arrow keys. The width is kept in this browser.

### Browse channels

`/browse`, opened from the sidebar. A new Staff member lands here after accepting an invite.

- **The board:** every **Spark channel** by name, first, on a navy board headed "Spark channels" and "Chosen by Spark’s Admins for all staff." Two columns when the page (the main area, beside the sidebar) is at least 672px wide, and one below that, as on a phone. Each has its name and **Join**, or "Joined".
- **More Public channels:** every other Public channel, under the board, with "For a class, trip, team or task. Anyone can create one." It's closed at first. **See all {n}, A to Z** opens it on the same page, grouped by first letter, each Channel with **Join** or "Joined". A name that doesn't start with a letter from A to Z is under "#", which comes first. **Hide them** closes it.
- Clicking a name opens the Channel. Joining leaves the Staff member on the page, and a Join that fails says why under its row. No member counts show on this page.
- **Descriptions:** a tooltip on hovering over the name or reaching it with the keyboard, in both groups. A phone or a touch tablet has no hover, so there the description is one line under the name. No description, no tooltip.
- **Find a Channel:** typing filters both groups at once, by name and description, ignoring accents and capitals. Spark channels stay on the board, and the other matches open under "More Public channels" by themselves. A group with no match is left out, and so are the links that open and close the lists. Archived channels aren't included: search finds those.
- Escape or the box's × (labelled "Clear") clears the filter, and so does **Browse channels** in the sidebar. With no match: "No Channel matches “{text}”. Private channels aren’t listed here." and a **Clear** button.
- **Archived channels:** **See Archived channels**, at the bottom, opens them under the link, and **Hide Archived channels** closes them. They are every Archived Public channel, Spark channels included, plus the Archived Private channels the Staff member is a member of, each with a lock. Nobody else gets those, company Admins and people with a [Shared Thread](product.md#shared-threads) in one included. Each row shows its description under its name. Nobody can join an Archived channel, so there's no **Join**, only "Joined" on the ones they're in. Clicking the name opens the Channel, read-only.
- **Private channels, for Admins only:** **See Private channels**, beside See Archived channels, opens every Private channel under the links, A to Z, and **Hide Private channels** closes it. Opening one of the two lists closes the other. Each row shows a lock, the name, everyone in the Channel (Deactivated members marked), an "Archived" badge when it applies and "Joined" on the ones the Admin is in. Clicking the name opens the Channel. Nobody else has the link ([product.md](product.md#admins-and-private-channels)).
- The board and More Public channels never hold Archived or Private channels.
- **The URL** holds the open list (`/browse?list=public`, `?list=archived` or, for Admins, `?list=private`), so Back closes it, and one is open at a time. It also holds the filter (`?find=`). Typing adds no Back step. Coming back from a Channel shows the same results. An old bookmark, such as `?list=local` or `?list=spark`, opens the page with every list closed, and so does `?list=private` for anyone else.
- With no Spark channels, the board says "No Spark channels yet. An Admin chooses them in a Channel’s settings." With no other Public channels, More Public channels is left out. With no Archived channels, opening them says so.
- While the Channels load, a skeleton of the board shows. If they fail to load, the message shows in its place.

### Channel view

A white **Channel bar** sits above a grey feed of Thread rows.

The Channel bar has:

- the name (with a lock icon if Private), the member count, **+ New Thread** and **Settings**;
- an Archived notice, when the Channel is Archived;
- **Threads** and **Members** tabs, with the Thread list controls at the far right on the Threads tab: Status (Open, Resolved, All), Pings (All, With Pings), sort (Latest activity or Date started) and direction, with an "N Resolved hidden" note. They wrap under the tabs when the bar is narrow.

A Staff member viewing a Public channel they haven't joined sees **+ New Thread** and then a secondary **Join** button, before Settings. On a phone the three have a row of their own, which + New Thread fills. Join goes once they've joined.

**Settings** opens the Channel settings dialog for everyone who can read the Channel. Clicking the Channel's name opens the same dialog, as a shortcut: the name looks the same at rest and underlines on hover and focus. The Channel name in the Thread header doesn't open it. The dialog shows the name, the description, "Who can resolve threads?", the visibility and, for a Public channel, whether it's a **Spark channel**. Channel admins change the first four there. Only company Admins get the **Spark channel** tick box ("Shown first on Browse channels, for all staff."), and one who isn't a Channel admin of the Public channel changes only that, and reads the rest. Everyone else, and everyone in an Archived channel, reads them only. Whoever gets no tick box, a Channel admin included, sees a "Spark channel" line ("Chosen by Spark’s Admins for all staff.") only when it is one. A bottom section holds Archive or Unarchive, for whoever may, Leave, for members, and Delete, for [company Admins who may](product.md#deleting-a-channel). Archive, Leave and Delete ask first; Unarchive happens at once. Delete's question says that every Thread, Thread Response and Attachment goes, for everyone, and can't be undone, and suggests archiving instead when the Channel isn't Archived. The Admin types the Channel's name to confirm; a wrong one is said under the field. Afterwards they, and everyone else with the Channel or one of its Threads open, land on [Browse channels](#browse-channels) with a toast saying "<name> was deleted". Channel admins manage members from the Members tab.

Each **Thread row** is a white card (flat on the feed once Resolved) showing:

- the author and time, in the short format (see [Times](#baseline-behaviours));
- the Thread number and title, such as `#7 Timetable change for January`, with the number in muted text at the title's size (see [Thread number](../../GLOSSARY.md));
- a preview of the description;
- the first Attachments;
- "N Thread Responses · N new", with "N new" in Ping Pink (`--ping`);
- a Saved marker and an "@You" marker when they apply;
- inline Acknowledge buttons at the top right: ✓ mark read, 👍 react, 🔖 Save.

A Resolved thread row sits flat on the feed instead of on a card, with a muted title and a "Resolved" badge, so it reads as finished; its Ping and Acknowledge controls keep full strength. A System thread row is styled as coming from Ping, not from a person. A Deactivated author shows greyed with a "Deactivated" label.

The **Members** tab lists members, marks Channel admins, and shows Deactivated members greyed with their label.

**The Admin view.** An Admin viewing a Private channel they aren't in has a banner across the top, above the Channel bar and any open Thread: "You’re not in this Private channel. You can read it, and opening it is recorded.", with **Make me Channel admin**. On a phone, and in the Thread modal, the open Thread carries it. There's no + New Thread, no composer and no Acknowledge button, even on a row whose Thread is shared with the Admin: opening it is how they take part. The Members tab has **Make me Channel admin** too. Once they've pressed it, the banner goes and the Channel works as for any Channel admin.

### Thread view

- Opens as a side panel on the right of the Channel view. The Staff member can resize it like the sidebar, by dragging its edge or with the arrow keys, and the width is kept in this browser.
- **Expand.** On a laptop, an Expand button in the header turns the Thread view into a modal over the whole app, sidebar included, and the same button (now Collapse) turns it back. Focus stays inside the modal. Esc or a click on the backdrop collapses it to the side panel, with focus back on Expand; neither closes the Thread. Whatever is open inside it (a menu, a dialog, the Mention picker) takes Esc first. The X closes the Thread in either mode.
- The mode is kept in this browser, like the width: while expanded, every Thread opens expanded, whether from the feed, a Ping, Saved, search or a link. A new browser starts with the side panel. The URL is the same in both modes. A phone has no Expand, since the Thread already fills the screen.
- Its header starts with the Channel, as plain text: `# Front desk`, with a lock after the name for a Private channel. On a phone, the way back to the Channel takes its place. Then the Acknowledge buttons (mark read, react, Save) and, on an open Thread, Resolve when allowed.
- **Shared with.** In Private channels too, for the same people. Just before Save sit the avatars of the people the Thread is shared with, you first: up to three, or two and "+N". They open a panel listing everyone, who added them and when, with a × for those you can unshare and **Remove me** on your own row. Each acts at once. In a Private channel, Remove me takes you to Shared Threads, because you can no longer read the Thread. Whoever can add people also has "Add someone by name" there, which finds active Staff members who aren't in the Channel or the Thread. With nobody yet, it's a **Share Thread** button, only for whoever can add people.
- **Add me to this Thread.** In a Public channel, someone who could take part but isn't in the Channel or the Thread sees a box in the composer's place: "Want to respond?" and the button, which adds them at once and puts them in the composer. On a Resolved thread the grey box holds the button instead, and Reopen follows once they're added.
- **A Mention of someone outside** the Channel and the Thread is a grey pill with an icon after the name and the tooltip "Not in this Channel or Thread". For whoever can add people, clicking it opens a small card with **Add to this Thread**. For anyone else, a tap shows the tooltip.
- Resolve opens a dialog, "Resolve this Thread?", which says resolving closes it for everyone and Pings everyone else following it. It has an optional "Why is it resolved?" field. Confirming resolves the Thread and posts the "Resolved by <name>" Thread Response.
- A Resolved thread shows a strip under the header: "Resolved by <name> · <time>", with the time in the long format, and Reopen when allowed. Reopen happens at once and posts "Reopened by <name>". In the composer's place, a grey box of its shape says "This Thread is Resolved" and "Reopen it to respond.", with a lock and Reopen. Someone who isn't allowed to reopen it sees "Resolved by <name>" and "Nobody can respond until it's reopened." instead, so they know who to ask.
- Then the Thread itself, its title led by its number (`#7`) in muted text one step smaller than the title, its Thread Responses (each byline in the long format, so the order and timing of answers is clear), a "N new" divider above the Thread Responses that are new since you last Acknowledged, and the composer at the bottom for members and anyone the Thread is shared with.
- Opening a Thread never clears its Ping.
- **The "N new" divider** sits above the Thread Responses from the moment your Ping began, and N counts the Thread Responses under it.
- **What's new is tinted.** Every Thread Response under the divider has a light Ping Pink tint. When your Ping began with the Thread itself, the Thread is tinted too. The tint stays until you Acknowledge the Thread (mark read, react, Save it or a Thread Response, or send a Thread Response); scrolling past it or reopening the Thread doesn't clear it. The divider and its count carry the same news without colour.
- **Where it opens.** With a Ping, the Thread opens scrolled to the "N new" divider. It opens at the top when you have no Ping, when the Thread itself is new to you, and when your Ping has no Thread Response after it began (a Mention added in an edit, a reaction, or being added to the Thread). A search result or Thread Response link scrolls to its own target instead. It scrolls there once per open: a live update never takes the view back to the divider.
- **Live arrivals.** A Thread Response that arrives while the Thread is open is tinted and counted when it falls under the divider. The view follows it only when you were already at the bottom.
- **Save a Thread Response.** Each Thread Response has a 🔖 button just before its ⋯ menu, for every viewer. It's filled once Saved, and clicking it again removes it from Saved.
- The Thread and each Thread Response have a ⋯ menu that every viewer sees. It starts with **Copy link**, which copies the Thread link or Thread Response link and says "Link copied" (or "Couldn't copy link"), then Edit and Delete… when allowed. A Thread Response link opens the Thread scrolled to that Thread Response, marked.
- Placeholders: "Thread Response deleted" and "Attachment removed by <name>".
- Edited content shows "edited", or "edited by <name>" when someone other than the author edited it.

### Home

The main area at `/` shows two tiles side by side: how many Threads have a Ping for you, and how many Threads and Thread Responses you've Saved. Each tile is a large number in its signal colour (pink for Pings, green for Saved), with what it counts under it and the view's name, and opens the Pings or Saved view.

- At zero, the number is grey: Pings reads "You're all caught up", and Saved suggests saving a Thread or Thread Response to come back to it.
- While loading, each tile keeps its size, so nothing moves when the numbers arrive. A failed load shows the error in the tile with **Try again**.
- The numbers update live as Pings arrive and things are Saved or removed from Saved.

### Pings and Saved views

**Saved** is one list of Threads and Thread Responses, ordered by when each was saved, newest first. A Thread uses the same row as the Channel feed, with the Channel name on it. A Thread Response has a card of its own:

- its author and time, in the short format, and a "Resolved" badge when its Thread is Resolved;
- the start of its text, up to three lines;
- under it, "Thread Response in", the Thread's number and title, and the Channel name;
- 🔖 at the right, to remove it from Saved.

The whole card opens the Thread at that Thread Response, marked, as its link does.

**Pings** has slimmer rows of its own, so more Threads fit on the screen. They are ordered by when each Ping last changed, newest first. Each row shows:

- the Ping's count in a Ping Pink pill at the left;
- the Thread's title, without its Thread number, and an "@You" marker when it applies;
- under the title, the Channel name, "N Thread Responses" and when the Ping last changed, in the short format. That can be later than the Thread's Latest activity: a Mention added in an edit changes the Ping only;
- ✓ mark read at the right, its only Acknowledge button. Reacting and Save are inside the Thread.

A long title is cut after one line, or two on a phone, and shows in full on hover. On a phone the Channel name has its own line, and Mark read is full width under the row. A Resolved thread sits flat with a muted title and no badge, and a System thread keeps its dashed border; a screen reader still hears "new" after the count, and "Resolved".

### Shared Threads

The Threads shared with you ([product.md](product.md#shared-threads)), with **Status**, **Channel** and **Sort** under the title, as the same menu buttons as a Channel's Thread list. The rows are as slim as the Pings view's:

- the Thread's title, and an "@You" marker when it applies;
- under it, the Channel name, "N Thread Responses" and the time the list is sorted by, in the short format;
- at the right, "N new" in a Ping Pink pill, or a "Resolved" tag when there's no Ping. A Resolved thread sits flat with a muted title.

There's no preview, author, Thread number, reactions or Acknowledge button. Titles are cut, and the Channel name moves to its own line on a phone, as in the Pings view. Clicking a row opens the Thread in its Channel. When the list is empty, it says whether nothing is shared with you or nothing matches the choices.

### Composer

- A TipTap editor with the allowed formatting only: headings, bold, italic, underline, strikethrough, inline code, code blocks, bullet and numbered lists, blockquotes, links, Mentions (@) and emoji.
- The @ picker offers every active Staff member, and marks those outside the Channel "Not in Channel".
- A new Thread has a title and a description.
- On a Resolved thread the composer gives way to a note (see [Thread view](#thread-view)). Anything being written when the Thread was resolved is kept, and is there again once it's reopened. A send that arrives just after the Thread was resolved is refused, the note says it wasn't sent, and nothing written is lost. Focus moves from the composer to the note. A file that waited more than 24 hours to be sent has been swept, so once the Thread is reopened it says to attach it again.
- An edit opened on a Resolved thread, or by an author who can no longer respond, has no Attach files, and @ offers only the people already Mentioned. A company Admin keeps both on an open Thread.
- **The Mention dialog.** Sending a post that newly Mentions people who are in neither the Channel nor the Thread first asks whether to add them ([product.md](product.md#mentions)). For one person: "Add Núria Costa to this Thread?", with Cancel, "Send without adding" and "Add and send". For several, a list with everyone ticked, and "Add 3 and send". Starting a Thread says "start" and an edit says "save". Cancel goes back to the text, unsent. In a Private channel it says that whoever is added can read the Thread, and that anyone else won't be notified.
- Attachments can be added while writing, with upload progress shown before sending. Images show inline previews and other files show as chips.

### User settings

A page at `/settings`, reached from **User settings** in the avatar menu, where each Staff member changes their own settings. It has two sections:

- **Profile:** the display name, with **Save name**. "Saved." shows beside the button, and the new name shows in the top bar at once.
- **Email:** the current email, a field for a new one and **Your password**, with **Send link**. The email changes only when the link sent to the new address is opened; until then the page says where the link went and which email still signs in.

The theme stays in the avatar menu, where it switches in one click. On a phone, the page's bar starts with a link back to Channels, as on the Staff members screen.

### Admin screens

Reached from the avatar menu, for Admins only:

- **Staff members:** everyone with their role and state. Invited people show Resend and Cancel (and "Expired, Resend" or "Email not sent, Resend" when those apply). Actions: invite, change role, Deactivate, reactivate, and change a Member's email.
  - An active Staff member's **Manage** menu holds Make Admin… or Make Member, Change email… and Deactivate…. On an Admin's row, Change email is disabled, with the tooltip "Admins change their own email in User settings." For 7 days after someone stops being an Admin it's disabled on their row too: "They were an Admin until recently, so their email can't be changed until 30 December. If they've lost their inbox, ask Patrick."
  - A Deactivated Staff member's **Manage** menu holds Reactivate (Reactivate… for an Admin) and a disabled Change email, with the tooltip "You can't change a Deactivated Staff member's email. Reactivate them first."
  - **Change email…** opens a dialog with the Member's current email, a field for the new one, **Your password** and the line "Only do this after you've talked to [name]." Sending shows the toast "Link sent to [new address]. Their email changes when they open it." The row shows no pending state.
  - **Make Admin…**, and **Reactivate…** on an Admin's row, open a dialog that says what happens and asks for **Your password**. The invite dialog asks for it too. A wrong one shows "That isn't your password." on the field.

## Phone

- The home screen is the sidebar (Pings, Saved, Shared Threads and Sections) under the dark top bar, with search behind an icon.
- Tapping a Channel shows its Channel bar and Thread list. The Acknowledge buttons sit under each row, within thumb reach.
- Tapping a Thread opens it full screen, with the composer at the bottom. Until it's used, the composer is one line with Send beside it, so the Thread keeps most of the screen. A kept draft opens the same way. Tapping it opens the formatting buttons and Attach files. Sending, or tapping or swiping the Thread, folds it back to one line and keeps what was written and attached.
- Channels can't move between Sections on a phone, because that's done by drag and drop.

## Search

- One search bar, always visible on laptop (behind an icon on phone).

**The search dialog**

- Clicking or typing in the search bar, ⌘K or Ctrl+K, or `/` (when focus isn't in a text field) opens a dialog anchored to the top bar. The Channel or Thread you were in stays open underneath, and opening, typing in and closing the dialog never changes the route. On a phone, the search icon opens the same dialog as a full-screen sheet.
- Esc or clicking outside closes it, and focus returns to the search bar. It reopens with your last text selected, so typing replaces it and Enter re-runs it; a page reload clears it.
- With nothing typed it shows only the input and the key hints (↵ all results, esc close). It has no filter chips.
- About 150 ms after the last key it shows, in order: **All results for "X"** (↵, highlighted by default); **Only in #channel** (⇧↵), only when opened from a Channel or one of its Threads, and while it's highlighted the list shows only that Channel's Threads; up to 3 **Channels**; up to 5 **Threads**; and **Search Public channels too**, last, below a line. It looks in My Channels, best match first. The previous results stay until the new ones arrive, with a spinner in the input.
- A Thread row shows its number and title (`#7 Timetable change for January`, the number muted), `#channel` and a muted "Resolved" when it applies. A Channel row shows `#name`, a lock for Private and an "Archived" badge. Matched words are marked in Thread titles only; there are no snippets.
- When nothing matches, All results, Only in and Search Public channels too stay, with "No Channels or Threads match" above the last.
- The arrow keys move between rows, and Enter opens the highlighted one. A Channel row opens the Channel; a Thread row opens the Thread, scrolled to the matched Thread Response. Back returns to where you were.

**The search screen**

- **All results**, or Enter, opens the search screen (`/search?q=…`) as a new history entry. **Only in #channel** opens it with In set to that Channel, on the Threads tab, with Status All. **Search Public channels too** opens it with Scope set to My Channels + Public. Otherwise Scope and Sort start from their defaults.
- Browser Back, or the × on the screen, returns to the Channel or Thread you came from (Home when there is none). Typing keeps the chips. Typing, tabs and chips on the screen replace the history entry, and on the screen itself the search bar edits its text in place, with no dialog.
- Filter chips: **Scope** (My Channels by default, My Channels + Public), **In: #channel** (suggested when you came from a Channel), **From: person**, and **Status** (All by default, Open, Resolved). **Sort** (Best match by default, Newest first) sits beside them.
- When no Channels or no Threads match under My Channels, a **Search Public channels too** button below the message widens the Scope. For Threads it isn't offered while In is set, which searches its Channel whatever the Scope.
- Results have **All**, **Channels** and **Threads** tabs. A Thread result shows its number before its title, muted, as a Thread row does. Searching by number isn't supported. Archived channels carry an "Archived" badge. Opening a Thread Response match scrolls to that Thread Response.

The rules behind search are in [product.md](product.md#search).

## Baseline behaviours

- **Long lists.** A Thread list (a Channel feed, Pings, Saved or search results) loads 50 Threads at a time, with **Load more**. An open Thread loads all its Thread Responses.
- **Times.** Every time is in the browser's time zone, 24-hour, day before month. Lists (Thread rows in a Channel feed, Pings and Saved, and search results) use the **short format**: `12:07` today, `Yesterday 12:07`, `14 Dec` earlier this year, `14 Dec 2025` before that. The Thread view (the Thread, its Thread Responses and the Resolved strip) uses the **long format**, which always shows the time: `12:07` today, `Yesterday 12:07`, `14 Dec, 12:07` earlier this year, `14 Dec 2025, 12:07` before that. Hovering any time shows the full date and time, such as "Sunday 14 December 2025, 12:07".
- **Drafts.** The composer keeps an unsent draft in the browser, one per Thread and one per Channel for a new Thread, until it's sent or cleared.
- **Browsers.** Ping supports the latest two versions of Chrome, Safari, Firefox and Edge.
- **Accessibility.** Every action works from the keyboard, and text meets WCAG AA contrast.

Source: the [plan review](README.md#changes-from-the-plan-review).

## Other flows

- **Sign-in**, **forgot password** and **set password** (from an invite or reset link) pages.
- **One-time password step** ([#129](https://github.com/sparklanguages/ping/issues/129)), after a correct password when `SIGN_IN_CODES` is on, and after setting a password from an invite: "Check your email", one input (`autocomplete="one-time-code"`, numeric keyboard, pasted spaces stripped) that submits itself once 6 digits are in, **Trust this device for 30 days** (ticked), **Send a new one-time password** with its countdown, and **Use a different account** back to the password. It never shows the email address. A wrong, expired or used-up One-time password and a locked account each say what to do; an expired sign-in, or the last send for it, goes back to the password and says why. From an invite, that means the sign-in page, which shows the same message once (the invite page passes a fixed key, `?restart=timed-out` or `?restart=send-limit`, and the sign-in page removes it).
- **Accepting an invite** lands the new Staff member on **Browse channels**.
- **Create channel:** name, description, visibility and, for an Admin while Public is chosen, a **Spark channel** tick box, unticked.
- **Changing your email** sends a link to the new address, and the change takes effect when you open it. A link an Admin asked for opens the same page.
- **Leaving as the last active Channel admin** is stopped with an explanation (see [product.md](product.md#members-and-channel-admins)).
- **Deleting a Thread that has other people's Thread Responses** asks for confirmation and says how many Thread Responses will be deleted.

Source: [How should Ping's inbox, Channel and Thread screens look on laptop and phone?](https://github.com/sparklanguages/ping/issues/8#issuecomment-6862576413)
