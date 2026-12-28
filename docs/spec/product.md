# Product behaviour

What Ping does, rule by rule. The screens are in [screens.md](screens.md), and who may do each action is spelled out in [permissions.md](permissions.md).

## Staff members and roles

- A **Staff member** is a person employed by Spark who can sign in. There are about 20.
- Each Staff member has one company role: **Admin** or **Member**.
- Admins invite Staff members, set their role, and Deactivate and reactivate them. They can also edit or delete any Thread or Thread Response in Public channels and in Private channels they are members of.
- Admins can [find and read every Private channel](#admins-and-private-channels), without being able to write in it, and each opening is recorded. To everyone else, a Private channel they aren't in is hidden.
- Every active Admin gets an email when someone is invited as an Admin, made an Admin, or made a Member again. Someone made a Member gets it too. The emails name people, never addresses. A failed one is reported to Sentry and doesn't stop the change.
- Spark always has at least one active Admin. The last active Admin can't demote or Deactivate themself.
- A Staff member is in one of three states:
  - **Invited:** an Admin has invited them and they haven't set a password yet.
  - **Active:** they have joined and can sign in.
  - **Deactivated:** they can no longer sign in. See [Deactivation](#deactivation).

### Your password, again

- Ping asks for your own password again before an action that changes who can get in:
  - changing your own email;
  - inviting someone, as Admin or Member;
  - making someone an Admin;
  - changing a Member's email as an Admin;
  - reactivating an Admin.
- The password goes with the action itself. Ping doesn't remember that you typed it, so the next action asks again.
- After 5 wrong passwords in 15 minutes, these actions are refused until the 15 minutes are over, or until you reset your password. You can still sign in and use the rest of Ping.
- Wrong passwords are recorded in the [audit log](#audit-log).

### Profiles

- Every Staff member can change their own display name, on the [User settings](screens.md#user-settings) page.
- Every Staff member can change their own email there too. Ping asks for their password, sends a link to the new address and a notice to the current one, and the change takes effect when they open the link. The notice says to reset the password if it wasn't them, which cancels the link. They stay signed in, and their Trusted devices stay, but any unused reset link and any sign-in in progress stop working.
- An Admin can change an active Member's email from the Staff members screen, for someone who has lost their inbox ([#147](https://github.com/sparklanguages/ping/issues/147)):
  - Ping asks for the Admin's password, then sends a link to the new address. The email changes only when it's opened. At the same time it emails the old address: "[Admin] asked to change your Ping email to [new address]. If you didn't ask for this, tell a Ping Admin."
  - When the link is opened, the Member is signed out everywhere, every device they trusted is forgotten, any unused reset link and any sign-in in progress stop working, and every other active Admin gets an email naming who changed whose email.
  - For 7 days after someone stops being an Admin, no Admin can change their email, whoever made them a Member. The app says until which date, and to ask Patrick if they've lost their inbox. They can still change it themself.
  - The link works only while the Admin is still an active Admin and the Member is still an active Member, and not in the 7 days after that Member stopped being an Admin.
  - Admins can't change another Admin's email, their own (that's in User settings), a Deactivated Staff member's (reactivate them first) or an Invited person's.
- An Admin could use this to take over a Member's account and read their Private channels. [ADR 0004](../adr/0004-rls-roles-and-staff-member-table.md#amendment-2026-12-16-admins-can-change-a-members-email) accepts that risk and says what makes it noisy.
- A wrong email on an invite is fixed by cancelling the invite and sending a new one. A Member locked out of their inbox asks an Admin, as above. An Admin locked out of theirs, or someone who was an Admin in the last 7 days, asks Patrick, who moves them to a new address with `pnpm staff:change-email` (see [One-time passwords](#one-time-passwords)).
- There are no profile photos in the MVP. Ping shows coloured initials.

Source: decided while writing this spec, then changed in the [plan review](README.md#changes-from-the-plan-review).

## Sign-in, invites and password reset

Sign-in is by email and password. Public sign-up is disabled: the only way in is an invite.

A password must be at least 12 characters, and Better Auth's breached-password check refuses one that appears in a known breach.

After 10 wrong passwords for one email in 5 minutes, whichever computers they come from, sign-in with that email is refused until the 5 minutes are over, even with the right password. The message says to wait 5 minutes or reset the password, and it's the same for an email nobody has. A Trusted device has 10 tries of its own, so wrong passwords typed elsewhere don't stop someone signing in there. Resetting the password starts the count again.

### One-time passwords

Added after the MVP ([#129](https://github.com/sparklanguages/ping/issues/129), [ADR 0010](../adr/0010-email-one-time-passwords.md)), and switched on with `SIGN_IN_CODES=on`. With it off, sign-in is the password alone.

- After a correct password, Ping emails every Staff member, Admins included, a 6-digit **One-time password** and asks for it. There is no authenticator app, no backup codes and no setup: every Staff member's email is already verified. Nobody is exempt, and nothing turns it off for one person.
- A One-time password works once, for 10 minutes, and allows 5 wrong guesses. **Send a new one-time password** waits 60 seconds between sends, and allows 3 per sign-in. 10 wrong One-time passwords in a row, over all their sign-ins, lock the account for 15 minutes. Each Staff member is sent at most 10 an hour and 20 in 24 hours, over all their sign-ins; an email that fails to send doesn't count. Past that, the page says to try again later or reset the password, which starts the count again.
- **Trust this device** is ticked by default. On a **Trusted device** Ping doesn't ask again for 30 days, and each sign-in there renews the 30 days. Resetting the password forgets every Trusted device.
- Resetting the password also cancels any other sign-in in progress and any unused reset or email-change link.
- A Deactivated Staff member is refused at the password, before any One-time password is sent.
- Accepting an invite goes through the One-time password step too.
- Sessions open when it's switched on keep working until they expire (7 days at most).
- **Recovery:** a Staff member who lost their inbox can't get a One-time password or a reset link. Patrick runs `pnpm staff:change-email <current-email> <new-email>`. It refuses an address any Staff member uses (Active, Invited or Deactivated), signs them out everywhere, forgets their Trusted devices, cancels their unused links and any sign-in in progress, records an audit event and sends no email: Patrick confirms the new address with them.
- The email's subject is "Ping one-time password", with the One-time password alone on the first line and no other numbers anywhere, so phone mail apps can offer to copy it.

### The first Admin

- A one-time CLI command, `bootstrap-admin --email --name`, run by Patrick through `fly console`, creates an Admin invite and sends the normal invite email. The CLI never sets a password.
- It refuses to run if any Admin exists, whether active or Invited. Run again for the same Admin while still Invited, it issues a fresh link instead (their email went missing, and no Admin can Resend yet).
- Patrick is the bootstrap Admin and stays an Admin. He invites Doug and Inge as Admins through the app.

### Invites

- An Admin invites someone with a name, an email and a role (Admin or Member), and [their own password](#your-password-again). This creates the auth user (with no password yet) and the Staff member in one transaction.
- Inviting an email that's already in use is refused. The message says whether that person is active, Invited or Deactivated, and a Deactivated person is offered Reactivate instead.
- The invite link lasts 7 days and works once. Its token is stored hashed.
- **Invited** people appear only in the Admins' list of Staff members, with **Resend** and **Cancel**. They can't be added to Channels or mentioned until they join.
- **Resend** issues a new token and invalidates the old one. An expired invite stays Invited and shows "Expired, Resend".
- **Cancel** hard-deletes the Invited person, since they have written nothing. Deactivation applies only to people who have joined.
- **Accepting:** the link opens a set-password page showing the name and a read-only email. Submitting sets the password, marks the email verified, signs the person in (after a One-time password, when they're on) and lands them on **Browse channels**.

### Password reset

- Self-service from the sign-in page. The reset link lasts 1 hour and works once.
- Rate limits: at most 3 reset emails an hour and 5 in 24 hours for each address, and 30 in 24 hours for the whole deployment ([why](platform.md#email)), plus Better Auth's per-IP limiter. Only emails Ping sends, or tries to send, count: a request for an unknown, Invited or Deactivated email uses nothing.
- Past one of the limits on reset emails, the person still sees the generic reply and no email is sent. Someone who gets no reset email tells a Ping Admin.
- A completed reset signs the person out of every other session, and cancels their other unused links (reset and email change) and any sign-in in progress.
- Unknown, Invited and Deactivated emails all get the same reply ("If that account exists, we've sent a link") and no email is sent.

### Email sending

- Invite and reset emails are sent inline over SMTP (Resend), with no queue. Sender details are in [platform.md](platform.md#email).
- If an invite email fails, the invite still exists, the Admin sees "Email not sent, Resend", and the failure is reported to Sentry.
- If a reset email fails, the person still sees the generic reply, and the failure is reported to Sentry. The reply never waits for the email.

Source: [How do the first Admins get in, and how do invite and reset emails arrive?](https://github.com/sparklanguages/ping/issues/15#issuecomment-6863586131)

## Channels

- A **Channel** is a long-lived space for one topic: a 1:1 line with a manager, a task, a project or a team.
- Anyone can create a Channel and becomes its first **Channel admin**.
- A Channel is **Public** (any Staff member can find, view and join it) or **Private** (only its members can find and view it, apart from [Threads shared](#shared-threads) with someone outside it and [Admins](#admins-and-private-channels)).
- Admins choose which Public channels are **Spark channels**: the ones for all staff, which [Browse channels](screens.md#browse-channels) shows first. Every other Public channel sits one step further away, closed under **More Public channels**. This only decides where a Channel is listed: who can find it in search, read it and join it is the same for every Public channel. A Private channel is never a Spark channel.
- A new Public channel isn't a Spark channel unless an Admin creating it chooses that. Nobody else gets the choice.
- A Channel's settings are its name, description, visibility, whether it's a **Spark channel** (for a Public channel), and **Who can resolve threads?**, which is either "Any Channel member" (the default) or "Thread author and Channel admins".
- Only Channel admins change a Channel's settings, except whether it's a Spark channel. Only company Admins choose that, on any Public channel, whether or not they're in it. A Channel admin who isn't an Admin sees it but can't change it. Turning it on or off starts no System thread and Pings nobody. It's recorded in the [audit log](#audit-log).
- A Public channel can be turned Private, which starts a [System thread](#system-threads). A Private channel can never be made Public. Its members wrote in it expecting privacy, and one Channel admin shouldn't be able to show their messages to all of Spark. A Channel that should have been Public is created again.
- A Channel that turns Private stops being a Spark channel.
- When a Channel turns Private, every Staff member who isn't a member loses access at once (see [Losing access](#losing-access)).
- Archiving is the usual way to close a Channel. Only a company Admin can [delete one](#deleting-a-channel), and that can't be undone.

### Members and Channel admins

- Anyone can join a Public channel, and any Channel member can add people to it.
- Only Channel admins add people to a Private channel.
- Only active Staff members can be added. Invited and Deactivated people don't appear in pickers.
- Only Channel admins remove members, appoint Channel admins and remove the role.
- A Channel always has at least one active Channel admin.
- Anyone can leave a Channel, except its last active Channel admin. Ping stops them and says another member must be made Channel admin first. If they're the only member, it tells them to archive the Channel, or to add someone and make that person Channel admin.
- Automatic promotion happens only when a Staff member is Deactivated, never when someone leaves.
- Someone who leaves a Private channel loses access until they are added back, except to a Thread that was [shared with them](#shared-threads) before they joined.

### What company Admins can do to a Channel

- Archive and unarchive any Public channel and any Private channel they're a member of.
- [Delete](#deleting-a-channel) any Public channel and any Private channel they're a member of, Archived or not. Nobody else can delete a Channel, its Channel admins included.
- Make anyone, including themselves, a Channel admin of a Public channel, and only themselves in a Private one.
- Make any Public channel a [Spark channel](#channels), or stop it being one, unless it's Archived.
- Nothing else directly. To edit a Public channel's other settings or manage its members, an Admin makes themself Channel admin first, which shows in the member list.
- Read a Private channel they aren't a member of, and nothing else there until they make themself its Channel admin. If one of its Threads is shared with them, they can do there what anyone else it's shared with can.

### Admins and Private channels

An Admin can find and read every Private channel ([#131](https://github.com/sparklanguages/ping/issues/131), [ADR 0015](../adr/0015-access-to-private-channels-from-outside.md)). Staff members are told so when they're onboarded.

- **Finding one:** **See Private channels** on [Browse channels](screens.md#browse-channels), which only Admins have, lists every Private channel with its members, 1:1 and Archived ones included. A Private channel an Admin isn't in appears nowhere else: not in search, the sidebar or the other lists.
- **Reading it:** it opens straight away, from that list or from a link to the Channel, a Thread or an Attachment. The Admin sees everything the members see and can change nothing: no Threads, Thread Responses, reactions or Saves, and no editing, deleting or unsharing. They get no Pings and no live updates from it, except that it was deleted. A banner says so on the Channel and its Threads.
- **The record:** opening one is recorded in the [audit log](#audit-log), at most once per Admin and Channel in 24 hours. Loading the list isn't. Members aren't told.
- **A Thread there that's shared with the Admin** opens as it does for anyone it's shared with: they can write, there's no banner and nothing is recorded. The Channel itself and its other Threads are read-only and recorded.
- **Stepping in:** **Make me Channel admin**, in the banner or on the Members tab, makes the Admin a member and Channel admin. They can do this only for themself, and in an Archived Private channel too, so that one with nobody left can be unarchived. It starts no System thread and Pings nobody. It shows in the member list and is recorded.

Sources: [Who can do what in a Channel?](https://github.com/sparklanguages/ping/issues/6), [What happens to a Deactivated Staff member's Channels and Threads?](https://github.com/sparklanguages/ping/issues/5)

### Archive

- Channel admins archive and unarchive their Channel. Company Admins can too, as above.
- An **Archived channel** stays readable and searchable by everyone who could read it before. Its search results carry an "Archived" badge.
- An Archived channel leaves its members' sidebars and the Spark channels and More Public channels lists. It keeps its place in their Sections, so unarchiving puts it back where it was.
- **See Archived channels** on [Browse channels](screens.md#browse-channels) lists the Public ones to every Staff member, and a Private one only to its members. An Admin finds the other Archived Private channels under [See Private channels](#admins-and-private-channels).
- Archiving and unarchiving Ping nobody, apart from their System threads. Open Pings stay until they're Acknowledged.
- In an Archived channel:
  - **Blocked:** new Threads, Thread Responses and reactions; edits; deletes by authors; Resolve and reopen; changing settings; adding, removing or promoting members; joining.
  - **Still allowed:** reading and search; Acknowledging (mark read); Save; leaving; company Admins deleting Threads, Thread Responses and the Channel itself; removing Attachments, so personal data can always come down; unarchiving.

Source: decided while writing this spec. Leaving the sidebar: [#136](https://github.com/sparklanguages/ping/issues/136). Listing them: [#222](https://github.com/sparklanguages/ping/issues/222).

### Deleting a Channel

- Only company Admins delete a Channel: any Public one, and any Private one they're a member of. Archived ones count too. [Viewing a Private channel](#admins-and-private-channels) isn't enough, nor is having one of its Threads shared with them: they make themself its Channel admin first.
- **It removes everything,** for everyone: the Channel's Threads and Thread Responses, their reactions, Mentions and Attachments (the stored files too), every Ping and Saved entry for them, who they were shared with, its place in people's Sections and its members. The files go at the next daily clean-up, as with any other deletion.
- **It can't be undone,** and Ping says so first. The Admin types the Channel's name to confirm: capitals and accents count, but extra spaces, curly or straight quotes and the kind of dash don't. If someone renames the Channel meanwhile, the old name no longer works.
- **Anyone with the Channel or one of its Threads open** is taken to [Browse channels](screens.md#browse-channels) and told that it was deleted. It leaves everyone's sidebar, Pings and Saved at once. Nobody gets a Ping, and there's no System thread, as there's nowhere left to put one. An old link says "Channel not found".
- **The record:** the [audit log](#audit-log) keeps who deleted which Channel, by name, and when, but none of its content. What it had already recorded about the Channel stays too, until it's a year old.

Source: [#223](https://github.com/sparklanguages/ping/issues/223), which reversed "nobody can delete a Channel".

## Threads and Thread Responses

- A **Thread** is a sub-topic inside a Channel. It has a title and a rich-text description.
- A **Thread Response** is a rich-text message inside a Thread.
- Anyone who can read a Channel can start a Thread in it, so nobody has to join a Public channel to ask it something. Only Channel members, and anyone the Thread is shared with, send Thread Responses and react. In a Public channel's other Threads, a Staff member who hasn't joined can read and Acknowledge (mark read or Save). See [Shared Threads](#shared-threads).
- **Latest activity** is the later of when a Thread was started and when its newest Thread Response was posted. Edits and reactions don't count, and deleting a Thread Response doesn't move it back. Resolving and reopening move it only through the Thread Response each posts.

### Rich text

- The editor is TipTap. Bodies are stored as ProseMirror JSON ([ADR 0003](../adr/0003-rich-text-stored-as-prosemirror-json.md)).
- The server accepts only: headings; bold, italic, underline and strikethrough; inline code and code blocks; bullet and numbered lists; blockquotes; links with `http`, `https` or `mailto`; Mentions; and emoji as Unicode. It rejects any document with anything else, whatever the front end did.
- A link to a page of Ping itself (same address, such as a Thread link) opens in place. Any other link opens in a new tab.

### Editing

- Authors edit their own Thread (title and description) and their own Thread Responses at any time.
- Company Admins edit any Thread or Thread Response in Public channels and in Private channels they are members of, including content by Deactivated Staff members.
- Channel admins can't edit other people's content.
- Edits are marked "edited". When the editor isn't the author, the mark reads "edited by <name>".
- Only the latest text is kept. There is no edit history.
- On a Resolved thread, an edit can change the text but can't add a Mention or an Attachment, company Admins included. Those already there stay.

### Deleting

- Authors delete their own Threads and Thread Responses. Company Admins delete any Thread or Thread Response in Public channels and in Private channels they are members of.
- Channel admins can't delete other people's Threads or Thread Responses.
- **Deleting a Thread** removes it completely: its Thread Responses (including other people's), reactions, Mentions and Attachments, and everyone's Pings and Saved entries for it and its Thread Responses. When the author deletes a Thread that has other people's Thread Responses, a confirmation first says how many will go.
- **Deleting a Thread Response** removes its content, reactions and Attachments for real and leaves a "Thread Response deleted" placeholder, so the Thread still reads correctly. It leaves everyone's Saved list.

### Reactions

- Channel members, and anyone the Thread is shared with, react to a Thread or a Thread Response with any Unicode emoji. Each person can add each emoji once per item.
- A newly added reaction Pings only the author of the Thread or Thread Response it's on and, for a Thread Response, whoever started the Thread ([#208](https://github.com/sparklanguages/ping/issues/208)). The Ping doesn't say who reacted or with which emoji. Taking a reaction back leaves the Ping it raised; adding it again Pings again.

### Mentions

- Typing @ in a Thread or Thread Response picks a Staff member to Mention. A Mention Pings everyone who can read the Thread.
- Any active Staff member can be Mentioned, in a Private channel too. Mentioning a non-member doesn't make them join, and in a Private channel it doesn't let them read the Thread.
- **Mentioning someone who isn't in the Channel or the Thread** asks, before anything is posted, whether to add each of them to the Thread. It asks when starting a Thread, sending a Thread Response, and saving an edit that newly Mentions them.
  - **Add** [shares the Thread](#shared-threads) with them, so they can respond and get Pings for what follows.
  - **Don't add** gives them one Ping, for this Mention, and nothing after. In a Private channel they get no Ping at all, because they can't read the Thread, and the question says so.
  - **Cancel** posts nothing and leaves the text as it was.
- A Mention of someone who is in neither the Channel nor the Thread says so to everyone who reads it, old Mentions included. It goes by who is in them now, and leaves out Deactivated Staff members. Whoever can add people to the Thread can add them from there.
- An author who can no longer respond in a Thread can still edit their text, but can't add a Mention. Company Admins can.
- Mentions store the Staff member's ID, so renaming someone never breaks one.
- A Mention added in an edit Pings only the newly Mentioned people.

### Resolve and reopen

- A **Resolved thread** is marked finished. It's hidden from its Channel's Thread list unless someone shows resolved Threads, still appears in search, and can be reopened.
- The Channel's "Who can resolve threads?" setting decides who can resolve, and the same rule decides who can reopen. Anyone the Thread is [shared with](#shared-threads) can do both, whatever the setting.
- Anyone allowed to resolve in a Channel can resolve a Deactivated Staff member's open Threads.
- Nobody resolves a Thread silently, since Staff can mistake Resolve for something that affects only them. Resolve asks first, in a dialog that says it closes the Thread for everyone and that everyone else following it gets a Ping. The dialog has an optional reason. There is no other way to resolve, and no Channel setting changes this.
- Resolving posts a Thread Response by whoever resolved it: "Resolved by <name>: <reason>", or "Resolved by <name>." with no reason. Reopen asks nothing and posts "Reopened by <name>". Each is an ordinary Thread Response: it Pings like any other, moves Latest activity, Acknowledges its author's own Ping, and its author can edit it, prefix and all.
- Resolving a Resolved thread, or reopening an open one, changes nothing and posts nothing.
- A Resolved thread is locked: nobody can send a Thread Response in it until it's reopened, company Admins included. The same goes for System threads. The "Resolved by" and "Reopened by" Thread Responses are the only ones Ping still posts.
- Still allowed on a Resolved thread: reacting (which Pings as usual), Saving, marking read, editing and deleting as on an open Thread, and removing Attachments. An edit can't add anything new to the conversation (see [Editing](#editing)).
- If a Thread is resolved while someone is writing in it, their text is kept as a draft and comes back when it's reopened.

Source for the lock: [#242](https://github.com/sparklanguages/ping/issues/242).

### System threads

- A **System thread** is a Thread that Ping itself starts to announce a change to a Channel. Nobody can respond as its author.
- Ping starts one when:
  - a Channel turns Private;
  - a Channel is archived;
  - a Channel is unarchived;
  - a Deactivated sole Channel admin is replaced automatically (it names the new Channel admin and the Deactivated person, so the Channel can choose someone else).
- A System thread stores the Staff members involved by ID and renders their names when viewed, so names stay current.
- Like any new Thread, it Pings every active Channel member.
- It resolves and reopens like any other Thread. Every Channel member follows it, so its "Resolved by" Thread Response Pings the whole Channel, as any Thread Response there does.

Sources: [Who can do what in a Channel?](https://github.com/sparklanguages/ping/issues/6), [Exactly when does a Ping appear, update and clear?](https://github.com/sparklanguages/ping/issues/7), [What is Ping's data model?](https://github.com/sparklanguages/ping/issues/11#issuecomment-6861774289)

## Pings

A **Ping** tells one Staff member about other people's new activity in one Thread, with a count of what's new since they last Acknowledged it.

### The core rule

- Each Staff member has at most one open Ping per Thread.
- While a Ping is open, new activity raises its count. The count covers new Threads, Thread Responses, Mentions, being added to a Thread, and reactions to your own Thread Responses or anything in a Thread you started, since the last Acknowledge.
- Acknowledging clears the Ping. The next new activity starts a fresh Ping at 1.
- Viewing a Thread never clears its Ping.

### Who gets a Ping

- **A new Thread** (including a System thread): every active Channel member except its author.
- **A new Thread Response:**
  - every active Channel member;
  - plus everyone the Thread is [shared with](#shared-threads);
  - plus anyone Mentioned in it.
- **A Mention:** the Mentioned person, always.
- **Being added to a Thread** by someone else: the person added, once. Added through a Mention, they get one Ping for both. Adding yourself Pings nobody.
- **A reaction:** the author of the Thread or Thread Response it's on. A reaction to a Thread Response also Pings whoever started the Thread, and someone who wrote both gets one Ping. Nobody else, and only authors who can still read the Thread. Every emoji counts the same. The reaction on a Thread row is to the Thread itself, so it Pings whoever started the Thread. A System thread has no author, so reacting to it Pings nobody, and reacting to a Thread Response in one Pings only that Thread Response's author.
- Never the person who acted. Nothing you do yourself ever Pings you, including starting a Thread.
- Never for edits (except a newly added Mention), taking back a reaction or deleting. Resolving and reopening Ping only through the Thread Response each posts.
- Deactivated Staff members never get Pings.

### Acknowledge

To **Acknowledge** a Ping is to clear it by one of these actions:

- **Mark read.**
- **React** with an emoji, to the Thread or any of its Thread Responses.
- **Save** the Thread or any of its Thread Responses. Either clears the whole Ping, other new Thread Responses included.
- **Send a Thread Response** in the Thread.

### Edge cases

- **Activity after Acknowledging** creates a fresh Ping.
- **Saving a Thread or Thread Response** never causes a Ping, for anyone. Removing it from Saved leaves any Ping alone, and a Ping never adds anything to Saved.
- **Resolved threads and Archived channels:** existing Pings stay until Acknowledged.
- **Joining a Public channel** back-fills nothing. Pings start with the first activity after joining.
- **Deleting a Thread** removes its Pings for everyone. Deleting a Thread Response doesn't change open Ping counts, and nothing is recounted.

### Losing access

One clean-up routine handles all of these cases. Saved Thread Responses follow the Saved Threads named here: they're kept and lost in the same cases.

- **Leaving a Public channel:** you keep your Pings and Saved Threads for it, because you can still read it. You lose its Section placement. New activity there no longer Pings you, except in a Thread shared with you, a Mention, or a reaction to something you wrote.
- **Leaving, or being removed from, a Private channel:** you lose your Pings, Saved Threads and Section placement for it. A Thread that was shared with you before you joined is shared with you again, and you keep your Ping and Saved Thread for that one.
- **Being unshared from a Thread in a Private channel,** or removing yourself: you lose your Ping and Saved Thread for it.
- **A Channel turning Private:** every non-member loses their Pings, Saved Threads and Section placement for it, and every share in it ends, members' unused ones included, in the same transaction as the change.
- **Being Deactivated:** see [Deactivation](#deactivation).

Sources: [Exactly when does a Ping appear, update and clear?](https://github.com/sparklanguages/ping/issues/7), refined by [What is Ping's data model?](https://github.com/sparklanguages/ping/issues/11#issuecomment-6861774289)

## Shared Threads

A Thread can be shared with a Staff member who isn't in its Channel ([#214](https://github.com/sparklanguages/ping/issues/214), [ADR 0014](../adr/0014-shared-threads.md)). What follows holds for Public and Private channels alike, except where [Private channels](#shared-threads-in-private-channels) differ.

- **Starting one.** Anyone starts a Thread in a Public channel without joining it. The Thread is shared with them automatically, and the Channel's members are Pinged as for any new Thread.
- **Adding yourself.** Anyone reading a Thread in a Public channel they aren't in can add themself to it, without asking, even after being unshared.
- **Adding other people.** Anyone who can take part in the Thread, so Channel members and anyone it's shared with, can add any active Staff member who isn't in the Channel. They do it from the Thread's header, from a Mention, or when posting a [Mention](#mentions). A company Admin who takes no part in it can add only the people they Mention in an edit.
- **What it allows.** In that Thread they can send Thread Responses, react, attach files, add other people, and resolve and reopen it whatever the Channel's "Who can resolve threads?" setting says. It gives them nothing in the Channel's other Threads.
- **Pings.** Each new Thread Response in it Pings them, including "Resolved by" and "Reopened by". Nothing else in the Channel does.
- **Unsharing.** These people can stop a Thread being shared with someone: whoever added them, whoever started the Thread, the Channel's admins, and a company Admin. It happens at once and nobody is told.
- **Remove me.** They can stop a Thread being shared with them at any time, on a Resolved thread too, but not in an Archived channel. As with being unshared, it happens at once. They can still read the Thread, and still edit and delete what they wrote, but an edit can't add an Attachment or a Mention. They stop getting its Pings, apart from Mentions and reactions to what they wrote. A Ping already open stays until it's Acknowledged. Someone who started the Thread and removes themself can no longer resolve it.
- **Joining the Channel** makes the share do nothing while they're a member, and leaving brings it back. A member who starts a Thread and then leaves isn't added to it.
- **On a Resolved thread** people can still be added, add themselves and be unshared. In an Archived channel none of that is possible.
- **Archiving** the Channel, or Deactivating the person, hides the share and stops new Pings through it. The share comes back when that's undone.
- **The Channel turning Private** ends every share in it.
- **The Shared Threads screen** lists the Threads shared with you. **Status** is Open (default), Resolved or All; **Channel** is All or one of them; **Sort** is Latest activity (default) or Date started, newest first. The choices are remembered in this browser. The sidebar counts the Open ones.
- Sharing in a Public channel isn't recorded in the audit log.

### Shared Threads in Private channels

In a Private channel the share is also what lets someone read the Thread ([#221](https://github.com/sparklanguages/ping/issues/221), [ADR 0015](../adr/0015-access-to-private-channels-from-outside.md)).

- **What they see.** The whole Thread, and the Channel's name, description and members. None of its other Threads: opening one answers as if it didn't exist. The Channel isn't in their sidebar, Browse channels or Channel search results.
- **Who can add them.** Channel members and anyone the Thread is shared with. Nobody outside can add themself or start a Thread there, and being a company Admin changes nothing.
- **Who can unshare.** Whoever added them, whoever started the Thread, and the Channel's admins. A company Admin only as a member.
- **Unsharing and Remove me** end their reading at once, and drop their Ping and Saved Thread. Someone still in the Thread has to add them back.
- **Joining, then leaving** the Channel brings an earlier share back, so removing someone from the Channel may leave them that one Thread. Its header shows them, and a Channel admin can unshare it.
- **Archiving** the Channel hides the Thread from them until it's unarchived. Their Ping and Saved Thread come back with it.
- **A Channel that turns Private** starts with no shares.
- **The audit log** records each person added and each one removed, by whom, and in which Thread.

Sources: [#120](https://github.com/sparklanguages/ping/issues/120), [#133](https://github.com/sparklanguages/ping/issues/133), [#221](https://github.com/sparklanguages/ping/issues/221).

## Saved

- **Saved** is each Staff member's personal list of Threads and Thread Responses to come back to: to read later when they have time, to respond to, to act on, or to keep information at hand. Nobody else sees it.
- **A single Thread Response** can be Saved, because in a long Thread that's often the part worth coming back to ([#241](https://github.com/sparklanguages/ping/issues/241)). Anyone who can read the Thread can Save it. Saving one doesn't Save its Thread, and the other way round.
- Saving a Thread or a Thread Response Acknowledges the Thread's Ping.
- Each leaves the list when its owner removes it, when they can no longer read the Thread, or when it's deleted. There's no history of removed items.

## Attachments

- Images and files can be attached to Threads and Thread Responses.
- **Limits** are fixed in code for the MVP: 20 MB per file, and 5 files per Thread or Thread Response. The server takes in two files at a time, one for each Staff member, and the rest wait their turn.
- There's no storage quota. Monitoring warns at 80% of the storage free tier.
- **Allowed types** are fixed in code: JPEG, PNG, WebP, GIF, PDF, Word, Excel and PowerPoint (OOXML), OpenDocument, TXT and CSV. The server checks magic bytes as well as the extension.
- **Images** are resized in the browser to about 2048 px on the long edge, to keep uploads small. The server doesn't rely on the browser for privacy. It strips all metadata, including GPS, from every JPEG, PNG, WebP and GIF it receives. It does this by cutting the metadata segments out of the file without decoding the image, so it needs very little memory. Other files are stored unchanged.
- **HEIC isn't accepted,** because the server can't strip it this way. iPhones normally convert a photo to JPEG when it's picked for upload.
- **Uploading while writing:** files upload while the post is still being written, so the composer can show progress. Until the post is saved, only the uploader can see them. Uploads never posted are swept after 24 hours.
- **Access:** exactly the Staff members who can read the Thread, including in Archived channels and Resolved threads. Every download goes through Ping's server, which checks permission and then hands out a signed link that expires in under 5 minutes. No link is ever public or permanent.
- **Downloads** are served with `Content-Disposition: attachment` (images inline) and `X-Content-Type-Options: nosniff`. There's no virus scanning in the MVP.
- **Removal:** the uploader, company Admins (in Public channels and in Private channels they are members of) and the Channel's admins can remove an Attachment. Removal deletes the file from storage for real, and an "Attachment removed by <name>" placeholder stays. This is a deliberate exception to "keep everything", so wrongly shared personal data can come down.
- Attachments by Deactivated Staff members are kept.

Source: [Are attachments in the MVP?](https://github.com/sparklanguages/ping/issues/4), with removal confirmed while writing this spec.

## Deactivation

- An Admin Deactivates a Staff member who has left. They can no longer sign in, and all their sessions end at once. Their unused reset and email-change links and any sign-in in progress are cancelled for good: reactivating them doesn't bring one back.
- **Kept:** their name and login, their Channel memberships and Channel admin roles (shown greyed with a "Deactivated" label), and everything they wrote, attributed to them with the same label.
- **Discarded:** their Saved list, Pings and Section placements.
- Threads shared with them stay shared, unseen, and come back if they're reactivated.
- They no longer appear when people are being picked, get no Pings, and don't count as active members or active Channel admins.
- Their open Threads stay open. Anyone allowed to resolve in that Channel can resolve them, and only company Admins can edit them.
- **Sole Channel admin:** if they were a Channel's only active Channel admin, the active member who joined it earliest is promoted (a tie goes to whoever became a Staff member first), and a System thread announces it.
- **Empty Channels:** a Channel left with no active members is archived automatically. A 1:1 Private channel where one person is Deactivated stays open: the other person becomes Channel admin and can archive it themselves.
- **Reactivation:** Admins can reactivate. Memberships and Channel admin roles come back as they were, and any promotions made meanwhile also stand. Saved and Pings start empty.

Source: [What happens to a Deactivated Staff member's Channels and Threads?](https://github.com/sparklanguages/ping/issues/5)

## Search

### What it looks in

- **Scope: My Channels**, the default: every Channel you're a member of, Public or Private, plus any [Thread shared with you](#shared-threads) and its Thread Responses. Nothing else from a Shared Thread's Channel. A Shared Thread in an Archived channel doesn't count, as on the Shared Threads screen.
- **Scope: My Channels + Public** adds every Public channel, joined or not.
- Private channels you aren't a member of are never searched, in either scope, apart from the Threads shared with you there. The Channel itself is never a result. Admins get no extra reach here, even for a Private channel they've opened.
- Archived channels, with an "Archived" badge on their results.
- Resolved threads, by default.
- Never deleted Threads or Thread Responses. Content by Deactivated Staff members stays searchable, and they can still be picked in the From filter.

### What it matches

- Channel name and description.
- Thread title, Thread description and Thread Response text.
- **Not** Attachment filenames, file contents or people's names.

### Matching

- English word-based full-text matching with stemming ("booking" also finds "booked"), using Postgres's own full-text search.
- The last word matches as a prefix while you type, and every word must match.
- No typo tolerance.

### Results and filters

- Searching starts in a dialog over the current view, so you never leave the Channel or Thread you were in. It shows the top 3 Channels and 5 Threads in My Channels as you type, best match first, offers to search only the Channel you opened it from or Public channels too, and hands off to the full search screen on Enter (see [screens.md](screens.md#search)).
- Tabs on the search screen: **All**, **Channels** and **Threads**. All shows the top few Channels above the Threads.
- One result per Thread. A match in the Thread's own title or description is the one shown. Otherwise the result shows the snippet of its best-matching Thread Response, and opening it scrolls to that Thread Response.
- **Sort: Best match** (default) or **Newest first**, for Channels and Threads alike.
  - Best match uses Postgres's own full-text ranking, so an old Thread that matches closely comes above a recent one that matches weakly. A match in a Thread's title counts for more than one in its text, and a match in a Channel's name for more than one in its description. A Thread ranks by its best match, across its own text and its matching Thread Responses. Ties go by Latest activity, newest first.
  - Newest first is by Latest activity.
- Filter chips: **Scope** (above), **In: #channel** (offered as a one-click suggestion when you search from inside a Channel, never applied by default), **From: person**, and **Status: All (default), Open or Resolved**. In overrides Scope: it finds that Channel's Threads even in a Public channel you haven't joined. The Channels tab follows Scope only.
- Because the default leaves out Channels you haven't joined, widening is one step away: the dialog has a **Search Public channels too** row, and the search screen offers the same when nothing matches in My Channels.
- Scope and Sort go back to the defaults each time search is opened from the dialog, except through Search Public channels too. They live in the URL and aren't remembered in the browser.
- Not in the MVP: date ranges, "has a link", "includes me", file search or people search.

### A Channel's Thread list (not search)

- **Status:** Open (default), Resolved or All.
- **Pings:** All (default) or With Pings, meaning Threads where you have a Ping right now. The label avoids "Unread", because Ping has no separate read state.
- **Sort:** Latest activity (default) or Date started, newest or oldest first.
- These choices are remembered per Channel in the browser only. A new device starts from the defaults.

Sources: [What can search find in the MVP?](https://github.com/sparklanguages/ping/issues/9), [#205](https://github.com/sparklanguages/ping/issues/205).

## Live updates

- Each open browser holds one Server-Sent Events connection. It carries new Threads and Thread Responses, reactions, resolve and reopen, and Ping counts, filtered to what that Staff member can read. It also carries edits, deletions, membership changes and Channel changes, so open screens stay correct.
- An event carries only IDs and a kind, never content. The browser then fetches what changed through the ordinary, permission-checked API, so the stream can't leak text a Staff member may not read.
- Every user action is an ordinary request. The stream only pushes.
- The server sends a heartbeat every 20–30 seconds. A client that reconnects resumes with `Last-Event-ID`; one that has fallen too far behind refetches.
- The connection ends with the session that opened it. Signing out or resetting the password closes it at once. A session that ended any other way, such as by expiring, gets no more events, and its connection closes at the next one.

Source: [Choose Ping's stack and hosting](https://github.com/sparklanguages/ping/issues/3) and [ADR 0001](../adr/0001-portable-low-cost-eu-stack.md).

## Audit log

Security-relevant actions are recorded and kept for one year: sign-ins (successful and failed; a failure says whether the password or the One-time password was wrong, or that there had been too many wrong ones, and a success on a Trusted device says so), a wrong password when Ping [asks for it again](#your-password-again), invites, role and email changes, Deactivations and reactivations, Channel visibility and membership changes, an Admin turning a Channel's Spark setting on or off, an Admin [deleting a Channel](#deleting-a-channel) (with its name), sharing and unsharing a Private channel's Thread, an Admin [opening a Private channel](#admins-and-private-channels) they aren't in, and company Admins editing or deleting other people's content. No other reads are logged. Nobody reads the log through the app; Patrick reads it in the database when needed.

Source: [How is Ping deployed, backed up and monitored?](https://github.com/sparklanguages/ping/issues/12#issuecomment-6862919205)
