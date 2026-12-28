// Channels: the request schemas both apps use, and the shape the server answers with.
import { z } from 'zod';

export const CHANNEL_NAME_MAX = 80;
export const CHANNEL_DESCRIPTION_MAX = 500;

// Every rule a Staff member can trip has a plain-English message: the UI shows it as is.

const channelVisibility = z.enum(['public', 'private'], { error: 'Choose Public or Private.' });
export type ChannelVisibility = z.infer<typeof channelVisibility>;

/**
 * A Spark channel is a Public channel that Admins chose for all Staff, shown first on Browse
 * channels. It never changes who can read a Channel. A Private channel is never one.
 */
const isSparkChannel = z.boolean({ error: 'Say whether it’s a Spark channel.' });

/** Why a Private channel can't be a Spark channel, by anyone. */
export const SPARK_IS_PUBLIC_MESSAGE = 'Only a Public channel can be a Spark channel.';
const NOT_PUBLIC_SPARK = { path: ['isSparkChannel'], message: SPARK_IS_PUBLIC_MESSAGE };

/** No Private channel is a Spark channel. */
const sparkFitsVisibility = (body: { visibility?: ChannelVisibility; isSparkChannel?: boolean }) =>
  body.visibility !== 'private' || body.isSparkChannel !== true;

/**
 * "Who can resolve threads?": any Channel member (the default), or only the Thread's
 * author and Channel admins. The same rule decides who can reopen.
 */
const resolvePolicy = z.enum(['any_member', 'author_and_channel_admins'], {
  error: 'Choose who can resolve threads.',
});
export type ResolvePolicy = z.infer<typeof resolvePolicy>;

const channelName = z
  .string({ error: 'Give the Channel a name.' })
  .trim()
  .min(1, 'Give the Channel a name.')
  .max(CHANNEL_NAME_MAX, `Keep the name to ${CHANNEL_NAME_MAX} characters or fewer.`);

const channelDescription = z
  .string({ error: 'The description must be text.' })
  .trim()
  .max(
    CHANNEL_DESCRIPTION_MAX,
    `Keep the description to ${CHANNEL_DESCRIPTION_MAX} characters or fewer.`,
  );

/** POST /api/channels. A Channel is a Spark channel only when `isSparkChannel` says so. */
export const createChannelBody = z
  .object({
    name: channelName,
    description: channelDescription.default(''),
    visibility: channelVisibility,
    isSparkChannel: isSparkChannel.optional(),
  })
  .refine(sparkFitsVisibility, NOT_PUBLIC_SPARK);
export type CreateChannelBody = z.input<typeof createChannelBody>;

/**
 * PATCH /api/channels/:channelId: change a Channel's settings, any of them. Visibility
 * takes Public too, so asking to make a Private channel Public reaches the server, which
 * refuses it for everyone.
 */
export const updateChannelBody = z
  .object({
    name: channelName.optional(),
    description: channelDescription.optional(),
    resolvePolicy: resolvePolicy.optional(),
    visibility: channelVisibility.optional(),
    isSparkChannel: isSparkChannel.optional(),
  })
  .refine(sparkFitsVisibility, NOT_PUBLIC_SPARK)
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Change at least one setting.',
  });
export type UpdateChannelBody = z.input<typeof updateChannelBody>;

/**
 * DELETE /api/channels/:channelId: the Channel's name, typed to confirm. The server compares it
 * with the name the Channel has now (`isChannelNameTyped`).
 */
export const deleteChannelBody = z.object({
  name: z
    .string({ error: 'Type the Channel’s name to confirm.' })
    .trim()
    .min(1, 'Type the Channel’s name to confirm.'),
});
export type DeleteChannelBody = z.input<typeof deleteChannelBody>;

/**
 * Whether someone typed the Channel's name as it shows on screen: capitals count, but not
 * how many spaces separate two words, which a page shows as one, or how an accent is encoded.
 * Nor do curly or straight quotes, the kind of dash, or an ellipsis for three dots: phones and
 * Macs change those while someone types.
 */
export function isChannelNameTyped(typed: string, name: string): boolean {
  const shown = (text: string) =>
    text
      .normalize('NFC')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[-\u2010-\u2015]+/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/\s+/g, ' ')
      .trim();
  return shown(typed) === shown(name);
}

/** The lists that GET /api/channels/browse can answer. */
const BROWSE_LISTS = ['spark', 'public', 'archived'] as const;
export type BrowseList = (typeof BROWSE_LISTS)[number];

/**
 * GET /api/channels/browse. No list answers every open Public channel, which is what Browse
 * channels asks for; it names a list only for the Archived ones. Tabs left open across the releases
 * that changed the page still ask for one list at a time, some by the two names used before Spark
 * channels, which are read as the new ones.
 */
export const browseChannelsQuery = z.object({
  list: z
    .union(
      [
        z.enum(BROWSE_LISTS),
        z.literal('communal').transform(() => 'spark' as const),
        z.literal('local').transform(() => 'public' as const),
      ],
      { error: 'Choose Spark, Public or Archived channels.' },
    )
    .optional(),
});

/**
 * The SPA's /browse route: the list opened under the Spark channels, and the text that filters the
 * page. No list, or any other value, opens none; `private` is for Admins only. The text isn't trimmed, so a space typed
 * mid-phrase stays; blank text is no filter.
 */
export const browseRouteSearch = z.object({
  list: z.enum(['public', 'archived', 'private']).optional().catch(undefined),
  find: z.string().regex(/\S/).optional().catch(undefined),
});

/** Routes under /api/channels/:channelId, and the SPA's Channel route. */
export const channelParams = z.object({
  channelId: z.uuid({ error: 'That isn’t a Channel link.' }).toLowerCase(),
});

/**
 * GET /api/channels/:channelId, and its members and Threads. It matters only to a company Admin,
 * for a Private channel they aren't in. With no `view` they get what a Thread shared with them
 * gives, or, with none, the Admin view: the whole Channel, read-only, which is recorded. `admin`
 * asks for the Admin view even with a Shared Thread. `own` never opens it, for a screen that only
 * wants the Channel's name.
 */
export const channelViewQuery = z.object({
  view: z.enum(['admin', 'own'], { error: 'That isn’t a view of a Channel.' }).optional(),
});
export type ChannelViewChoice = z.infer<typeof channelViewQuery>['view'];

const staffId = z.uuid({ error: 'That isn’t a Staff member.' }).toLowerCase();

/** Routes under /api/channels/:channelId/members/:staffId. */
export const channelMemberParams = channelParams.extend({ staffId });

/** POST /api/channels/:channelId/members: add someone. */
export const addChannelMemberBody = z.object({
  staffId: z.uuid({ error: 'Choose a Staff member to add.' }).toLowerCase(),
});

/** PATCH /api/channels/:channelId/members/:staffId: appoint a Channel admin or remove the role. */
export const setChannelAdminBody = z.object({
  isChannelAdmin: z.boolean({ error: 'Say whether they should be Channel admin.' }),
});

/** A row in a Channel's Members tab. Deactivated members stay listed, greyed. */
export type ChannelMemberView = {
  staffId: string;
  name: string;
  isChannelAdmin: boolean;
  isDeactivated: boolean;
};

/**
 * A Channel's Members tab: its members, and which controls the acting Staff member gets.
 * The server still decides every change.
 */
export type ChannelMembers = {
  members: ChannelMemberView[];
  /** Who is asking, so the tab can mark them and target "Make me Channel admin". */
  actorStaffId: string;
  can: {
    add: boolean;
    remove: boolean;
    setChannelAdmin: boolean;
    /** "Make me Channel admin": a company Admin who isn't one here. */
    makeSelfChannelAdmin: boolean;
  };
};

/** Someone the add-members picker offers: an active Staff member who isn't in the Channel. */
export type MemberCandidate = { staffId: string; name: string };

/** A Channel as the acting Staff member sees it. */
export type ChannelView = {
  id: string;
  name: string;
  description: string;
  visibility: ChannelVisibility;
  /** False for a Private channel, which is never one. */
  isSparkChannel: boolean;
  resolvePolicy: ResolvePolicy;
  memberCount: number;
  isMember: boolean;
  isChannelAdmin: boolean;
  isArchived: boolean;
  /**
   * Whether this is a company Admin's view of a Private channel they aren't in: read-only, and
   * opening it is recorded.
   */
  isAdminView: boolean;
  /**
   * Which Channel controls the viewer gets, decided by the server so the SPA only hides
   * what it would refuse. Unarchiving one that isn't Archived changes nothing.
   */
  can: {
    archive: boolean;
    unarchive: boolean;
    setSparkChannel: boolean;
    /** Whether asking for the Admin view (`channelViewQuery`) would show the whole Channel. */
    viewAsAdmin: boolean;
    delete: boolean;
  };
};

/** Someone in a Private channel, as "See Private channels" names them. */
export type ChannelMemberName = Pick<ChannelMemberView, 'staffId' | 'name' | 'isDeactivated'>;

/**
 * A row in "See Private channels", for company Admins: any Private channel, Archived or not, with
 * its members by name, Deactivated ones last. It says nothing of what's in the Channel.
 */
export type PrivateChannel = Pick<ChannelView, 'id' | 'name' | 'isArchived' | 'isMember'> & {
  members: ChannelMemberName[];
};

/** A row in the sidebar's Channels section: a Channel the Staff member is a member of. */
export type SidebarChannel = Pick<ChannelView, 'id' | 'name' | 'visibility'>;

/**
 * A row in Browse channels, and whether the Staff member is in the Channel. Only the Archived
 * list holds Private channels, and only the Staff member's own.
 */
export type BrowseChannel = Pick<
  ChannelView,
  'id' | 'name' | 'description' | 'visibility' | 'isSparkChannel' | 'memberCount' | 'isMember'
>;
