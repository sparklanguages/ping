## Design pick from #243, sitting 1: the Thread header

Patrick picked **avatars** on 22 Dec 2026, on fake data. Rules stay in #214. The Mention dialog, the icon and "Add me to this Thread" come in sitting 2.

### In the header

- 24px avatars, slightly overlapping, just before Save. You come first, then people in the order they were added.
- Up to three show. With four or more, two show and then "+7".
- **Shared with nobody:** a person-plus icon button named "Share Thread" in the same place.
- With Mark read and Resolve both showing, the header takes two rows at the panel's normal width.

### The panel it opens

- A 320px popover titled "Shared with", or "Share this Thread" with one line of explanation when it's empty.
- Each row: avatar, name, then "Added by Laura · 17 Dec" or "Started this Thread". For the second, leave the time out, because it gets cut off beside Remove me.
- **Removing:** an × on people the viewer may unshare, and nothing on the others. Your own row has **Remove me** instead. Both act at once, with no confirmation.
- **Adding:** an "Add someone by name" box under the list. Matches appear as you type, and a click adds that person. Channel members aren't offered.
- It works the same on a Resolved thread. A long list scrolls inside the panel.
- **Phone:** the same panel, with 40px remove buttons.
