# Ping

Ping is Spark's own staff-only tool for internal communication and work tracking. It learns from TECS Obs but shares no data, terminology or design with it.

## Organisation

**Spark**:
The company using the product. It has two branches: the English academy (on-site ESL classes) and the School tours programme (visiting schools from abroad, with Spanish classes).

**Staff member**:
A person employed by Spark who can sign in. Includes owners, teachers, administrative staff, maintenance and cleaning.
_Avoid_: Employee, account, personal

**Admin**:
A Staff member who invites, Deactivates and sets the role of Staff members for all of Spark, can make any Public channel a Spark channel or stop it being one, can delete any Public channel and any Private channel they are a member of, and can edit or delete any Thread or Thread Response in Public channels and in Private channels they are members of. Admins can find and read every Private channel, but in one they aren't in they can only read, which is recorded, until they make themself its Channel admin. Spark always has at least one active Admin.
_Avoid_: Coordinator, COORD, superuser

**Member**:
Any Staff member who is not an Admin.

**Invited**:
The state of a Staff member an Admin has invited who has not yet set a password. Only Admins see them, in the list of Staff members, and they can't be added to Channels or mentioned until they join. Cancelling an invite removes them entirely, because they have written nothing.
_Avoid_: Pending, unconfirmed

**Deactivated**:
The state of a Staff member who can no longer sign in. Everything they wrote is kept and they stay listed in their Channels, but they no longer appear when people are being picked, and their Saved list and Pings are discarded.
_Avoid_: Deleted, baja

## Signing in

**One-time password**:
A 6-digit number Ping emails to a Staff member after they enter a correct password, which they enter to finish signing in. It works once, for ten minutes. Every Staff member gets one, except on a Trusted device. "OTP" is fine in code and docs. One exception: the email that carries it calls it a "sign-in code", because Gmail may only offer its "Copy code" button for an email that names a code (#152).
_Avoid_: Code, sign-in code, verification code, 2FA

**Trusted device**:
A browser where a Staff member ticked "Trust this device" when they entered a One-time password. Ping doesn't ask for one there for 30 days, renewed at each sign-in. Resetting the password forgets every Trusted device.
_Avoid_: Remembered device

## Communication

**Channel**:
A long-lived space for one topic: a 1:1 line with a manager, a task, a project or a team.
_Avoid_: Observation, obs, group, room

**Public channel**:
A Channel that any Staff member can find, view and join. Admins can make it a Spark channel.

**Spark channel**:
A Public channel that Admins have chosen for all staff. Browse channels shows Spark channels first. Any Staff member can find, view and join it, like any Public channel.
_Avoid_: Communal channel, official channel, main channel, global channel

**Private channel**:
A Channel that only its members can find and view, with two exceptions: a Shared Thread, which also shows its person the Channel's name, description and members, and Admins, who can find and read every Private channel. It is never a Spark channel.

**Admin view**:
What an Admin sees of a Private channel they aren't a member of: everything its members see, read-only, under a banner that says so. Opening it is recorded. A Thread there that is shared with the Admin is a Shared Thread, not the Admin view.

**Channel member**:
A Staff member who belongs to a Channel. Anyone can join a Public channel and add others to it. Only Channel admins add Staff members to a Private channel. Anyone can leave a Channel, except its last active Channel admin.

**Archived channel**:
A Channel that is closed to new activity but can still be found and read: a Public one by any Staff member, a Private one only by its Channel members and Admins. Browse channels lists them one step further away. Archiving can be undone. Deleting a Channel, which only Admins can do, removes it and everything in it for good.
_Avoid_: Deleted channel (for an Archived one)

**Channel admin**:
A member of a Channel who may change its name, description, visibility, settings and members, but not whether it's a Spark channel, which only Admins choose. A Channel always has at least one active Channel admin. Channel admins do not edit or delete other people's Threads or Thread Responses, but they can remove any Attachment in their Channel.
_Avoid_: Owner, responsable

**Section**:
A named group of Channels in one Staff member's sidebar, such as Teaching or Building. Each Staff member creates their own Sections and drags Channels between them, and nobody else sees them. A Channel they haven't placed sits in the default Channels section.
_Avoid_: Folder, category, group

**Thread**:
A sub-topic inside a Channel, started by a post that has a title and a description.
_Avoid_: Post, seguimiento, ticket

**Thread number**:
A Thread's number in its Channel, written `#3`: each Channel numbers its Threads 1, 2, 3… in the order they were started, System threads included. "#3" in Front desk and "#3" in Teaching are different Threads. A deleted Thread's number is never reused. Typing "#3" stays plain text: it isn't a link.
_Avoid_: Ticket number, case number

**System thread**:
A Thread that Ping itself starts to announce a change to a Channel, such as a new Channel admin or a Public channel turning Private. Nobody can respond as its author.
_Avoid_: Bot post, automatic message

**Thread Response**:
A message sent inside a Thread to discuss its sub-topic.
_Avoid_: Response (on its own), reply, comment, respuesta

**Thread link**:
The address of a Thread, copied with Copy link from the Thread's menu, to paste into another Thread or Thread Response. It opens the Thread for anyone who can read it.
_Avoid_: Permalink, share link

**Thread Response link**:
A Thread link that also names one Thread Response: it opens the Thread scrolled to that Thread Response, marked.
_Avoid_: Permalink, share link, reply link

**Attachment**:
An image or file added to a Thread or Thread Response. Anyone who can read that Thread can open it.
_Avoid_: Upload, document, adjunto

**Shared Thread**:
A Thread that is shared with a Staff member who isn't a member of its Channel. They can take part in that Thread as a member would, and get a Ping for each new Thread Response in it, but have no part in the Channel's other Threads. Anyone taking part in the Thread can add others. In a Public channel, starting a Thread without joining shares it with whoever started it, and people can add themselves. In a Private channel the share is what lets them read the Thread, and they also see the Channel's name, description and members. Unsharing ends it.
_Avoid_: Guest, follower, watcher, invited Thread

**My Channels**:
The Channels a Staff member is a member of, Public or Private. In search it's the default Scope, and also takes in the Threads shared with them, but nothing else from those Threads' Channels.
_Avoid_: Joined channels, subscribed channels

**Resolved thread**:
A Thread marked finished and locked: nobody can send Thread Responses in it until it's reopened. It is hidden from its Channel's Thread list unless someone chooses to show resolved Threads, still appears in search, and can be reopened.
_Avoid_: Closed, finalizada, done

**Latest activity**:
When a Thread was last active: the later of when it was started and when its newest Thread Response was posted. Edits and reactions don't count; resolving and reopening count only through the Thread Response each posts.
_Avoid_: Last updated, last modified

**Mention**:
Naming a Staff member in a Thread or Thread Response with @ so that they get a Ping. Any active Staff member can be mentioned. Mentioning someone who is in neither the Channel nor the Thread asks whether to add them to the Thread too. In a Private channel, someone who isn't added gets no Ping, because they can't read the Thread.

## Attention

**Ping**:
An item telling one Staff member about other people's new activity in one Thread, with a count of what's new since they last acknowledged it. A Staff member has at most one Ping per Thread. It stays until that Staff member acknowledges it or can no longer read the Thread. (Ping is also the product's name.)
_Avoid_: Notification, alert

**Acknowledge**:
To clear a Ping by taking one of the allowed actions: mark it read, react with an emoji, Save it or one of its Thread Responses, or send a Thread Response. Viewing it alone does not count.
_Avoid_: Dismiss, seen

**Saved**:
A Staff member's personal list of Threads and Thread Responses to come back to: to read later when they have time, to respond to, to act on, or to keep information at hand. Saving either Acknowledges the Thread's Ping. Each leaves the list when that Staff member removes it or can no longer read it, or when it's deleted. Saving never causes a Ping.
_Avoid_: To Do, bookmark, task, pending

## Connected apps

**AI app**:
Claude, Gemini or ChatGPT, used by a Staff member with their own account. Claude means every Claude app, Claude Code included.
_Avoid_: Assistant, bot, chatbot, agent, LLM

**Connected app**:
An AI app that a Staff member has linked to Ping, so that it can read what they can read. It changes nothing in Ping, and it doesn't get the Admin view. A Staff member has at most one for each AI app. (Planned, not built yet.)
_Avoid_: Integration, connector, plugin
