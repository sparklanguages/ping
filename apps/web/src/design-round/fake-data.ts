// THROWAWAY (#243): fake data for the Shared Threads design round. Never merged.
import type {
  ChannelView,
  RichTextDoc,
  ThreadAuthor,
  ThreadResponseView,
  ThreadRow,
  ThreadView,
} from '@ping/shared';
import { useSyncExternalStore } from 'react';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

export type Person = { staffId: string; name: string };
const person = (n: number, name: string): Person => ({ staffId: uuid(n), name });
export const VIEWER = person(4, 'Pablo Serra');
const MARTA = person(1, 'Marta Ruiz');
export const JORDI = person(2, 'Jordi Puig');
export const LAURA = person(3, 'Laura Gómez');
export const NURIA = person(11, 'Núria Costa');
export const TOM = person(12, 'Tom Whitfield');
const AINA = person(13, 'Aina Ferrer');
const SERGI = person(14, 'Sergi Mas');
export const EMMA = person(15, 'Emma Clarke');
const ORIOL = person(16, 'Oriol Vila');
const CLARA = person(17, 'Clara Soler');
const DANI = person(18, 'Dani Roca');
export const MONTSE = person(19, 'Montserrat Casadevall-Fontanals');
export const EVERYONE = [VIEWER, NURIA, TOM, AINA, SERGI, EMMA, ORIOL, CLARA, DANI, MONTSE, MARTA];

const channel = (n: number, name: string, more: Partial<ChannelView> = {}): ChannelView => ({
  id: uuid(n),
  name,
  description: '',
  visibility: 'public',
  resolvePolicy: 'any_member',
  memberCount: 6,
  isMember: false,
  isChannelAdmin: false,
  isArchived: false,
  can: { archive: false, unarchive: false },
  ...more,
});
export const CHANNELS: ChannelView[] = [
  channel(101, 'Front desk', { isMember: true, memberCount: 8 }),
  channel(103, 'Teaching', { memberCount: 6 }),
  channel(104, 'Maintenance', { memberCount: 3 }),
  channel(105, 'School tours: spring programme and coaches', { memberCount: 11 }),
  channel(106, 'Kitchen', { isMember: true, memberCount: 4 }),
];
const channelName = (id: string) => CHANNELS.find((c) => c.id === id)?.name ?? '';

const text = (value: string): RichTextDoc => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
});
const author = (p: Person): ThreadAuthor => ({ ...p, isDeactivated: false });

/** The body, with each @n as a Mention. */
const bodyOf = (s: Seed): RichTextDoc =>
  s.mentions
    ? {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: s.body
              .split(/(@\d)/)
              .filter(Boolean)
              .map((part) => {
                const who = /^@\d$/.test(part) ? s.mentions?.[Number(part[1]) - 1] : undefined;
                return who
                  ? { type: 'mention', attrs: { id: who.staffId, label: who.name } }
                  : { type: 'text', text: part };
              }),
          },
        ],
      }
    : text(s.body);

type Seed = {
  id: number;
  channel: number;
  number: number;
  title: string;
  body: string;
  /** Mentions in the body, each written there as @1, @2… */
  mentions?: Person[];
  cannotResolve?: boolean;
  by: Person;
  started: number;
  latest: number;
  responses: number;
  pings?: number;
  mentionsYou?: boolean;
  resolved?: number;
  /** Who it's shared with, and who shared it. */
  shared: { who: Person; by: Person; at: number }[];
};
const SEEDS: Seed[] = [
  {
    id: 201,
    channel: 103,
    number: 41,
    title: 'Projector in room 4 keeps switching off',
    body: 'It turns itself off after about ten minutes, in the middle of class. I have tried another cable and another socket. Could someone look at it before the B2 group on Thursday?',
    by: VIEWER,
    started: 27,
    latest: 0.4,
    responses: 3,
    pings: 2,
    shared: [
      { who: VIEWER, by: VIEWER, at: 27 },
      { who: NURIA, by: VIEWER, at: 25 },
      { who: TOM, by: LAURA, at: 5 },
    ],
  },
  {
    id: 202,
    channel: 105,
    number: 118,
    title:
      'Coach for the Girona group on 14 March: the company needs final numbers and the names of both teachers by Friday',
    body: 'They hold the 55-seater until Friday at noon. After that it goes to another school.',
    by: EMMA,
    started: 50,
    latest: 1.2,
    responses: 12,
    pings: 1,
    mentionsYou: true,
    shared: [{ who: VIEWER, by: EMMA, at: 49 }],
  },
  {
    id: 203,
    channel: 104,
    number: 27,
    title: 'Water under the sink in the staff kitchen',
    body: 'A small puddle every morning. I have put a bucket there for now.',
    by: VIEWER,
    started: 74,
    latest: 21,
    responses: 5,
    shared: [
      { who: VIEWER, by: VIEWER, at: 74 },
      { who: CLARA, by: SERGI, at: 60 },
    ],
  },
  {
    id: 204,
    channel: 103,
    number: 36,
    title: 'Cover for Tuesday’s A1 class',
    body: 'I am at the dentist until 11:00. @1 offered to take the first hour. @2 or @3, could one of you do the second? @4 has the room keys.',
    mentions: [VIEWER, NURIA, TOM, MONTSE],
    by: LAURA,
    started: 120,
    latest: 46,
    responses: 8,
    shared: [{ who: VIEWER, by: LAURA, at: 118 }],
  },
  {
    id: 205,
    channel: 105,
    number: 109,
    title: 'Lost rucksack from the Tarragona trip',
    body: 'Blue, with a dinosaur keyring. The coach company is checking.',
    by: ORIOL,
    started: 200,
    latest: 98,
    responses: 1,
    shared: [{ who: VIEWER, by: ORIOL, at: 190 }],
  },
  {
    id: 206,
    channel: 103,
    number: 38,
    title: 'New exam timetable for June',
    body: 'Draft attached. Please check your own groups and say if anything clashes.',
    by: JORDI,
    started: 190,
    latest: 30,
    responses: 21,
    resolved: 30,
    shared: [VIEWER, NURIA, TOM, AINA, SERGI, EMMA, ORIOL, CLARA, MONTSE].map((who, i) => ({
      who,
      by: i % 2 ? JORDI : LAURA,
      at: 180 - i,
    })),
  },
  {
    id: 207,
    channel: 104,
    number: 22,
    title: 'Lock on the bike shed',
    body: 'The key sticks. A new one is ordered.',
    by: VIEWER,
    started: 400,
    latest: 300,
    responses: 4,
    resolved: 300,
    shared: [{ who: VIEWER, by: VIEWER, at: 400 }],
  },
  {
    id: 208,
    channel: 101,
    number: 63,
    title: 'Visitors’ badges are running out',
    body: 'About twenty left. Shall I order another box?',
    by: VIEWER,
    started: 6,
    latest: 3,
    responses: 2,
    shared: [],
  },
  {
    id: 210,
    channel: 101,
    number: 58,
    title: 'New phone for the front desk',
    body: 'It has arrived. The old one is in the cupboard.',
    by: LAURA,
    started: 90,
    latest: 30,
    responses: 3,
    resolved: 30,
    cannotResolve: true,
    shared: [],
  },
  {
    id: 211,
    channel: 103,
    number: 33,
    title: 'Books for the C1 group',
    body: 'Ordered and paid. They come on Monday.',
    by: LAURA,
    started: 140,
    latest: 60,
    responses: 3,
    resolved: 60,
    cannotResolve: true,
    shared: [],
  },
  {
    id: 209,
    channel: 103,
    number: 40,
    title: 'Whiteboard pens for the summer courses',
    body: 'We need four boxes, mostly black and blue.',
    by: AINA,
    started: 40,
    latest: 26,
    responses: 2,
    cannotResolve: true,
    shared: [],
  },
];

const read = new Set<string>();
const pingsOf = (s: Seed) => (read.has(uuid(s.id)) ? 0 : (s.pings ?? 0));
export const markRead = (threadId: string) => read.add(threadId);

function row(s: Seed): ThreadRow {
  return {
    id: uuid(s.id),
    channelId: uuid(s.channel),
    number: s.number,
    title: s.title,
    preview: s.body.replace(/@(\d)/g, (_, n) => `@${s.mentions?.[n - 1]?.name ?? ''}`),
    author: author(s.by),
    isSystem: false,
    system: null,
    createdAt: ago(s.started),
    latestActivityAt: ago(s.latest),
    responseCount: s.responses,
    reactions: s.id === 201 ? [{ emoji: '👍', count: 2, reacted: false }] : [],
    canReact: true,
    pingCount: pingsOf(s),
    isSaved: s.id === 203,
    resolvedAt: s.resolved === undefined ? null : ago(s.resolved),
    mentionsYou: s.mentionsYou ?? false,
    attachments: [],
    attachmentCount: 0,
  };
}

export type SharedRow = ThreadRow & { channelName: string };
/** Every Thread shared with the viewer. */
export const sharedRows = (): SharedRow[] =>
  SEEDS.filter((s) => s.shared.some((x) => x.who === VIEWER)).map((s) => ({
    ...row(s),
    channelName: channelName(uuid(s.channel)),
  }));
export const pingRows = () => sharedRows().filter((r) => r.pingCount > 0);
export const rowsIn = (channelId: string) =>
  SEEDS.filter((s) => uuid(s.channel) === channelId).map(row);

export function threadView(threadId: string): ThreadView | undefined {
  const s = SEEDS.find((x) => uuid(x.id) === threadId);
  if (!s) return undefined;
  const { preview: _preview, ...rest } = row(s);
  const count = pingsOf(s);
  return {
    ...rest,
    attachments: [],
    removedAttachments: [],
    body: bodyOf(s),
    mentionNames: {},
    edited: null,
    resolvedByName: s.resolved === undefined ? null : JORDI.name,
    canRespond: s.resolved === undefined,
    canRespondOnceReopened: s.resolved !== undefined,
    ping: count > 0 ? { count, firstAt: ago(s.latest + 0.3) } : null,
    canResolve: !s.cannotResolve,
    canEdit: s.by === VIEWER,
    canDelete: s.by === VIEWER,
  };
}

const REPLIES: [Person, string][] = [
  [LAURA, 'Thanks for saying. I had the same on Monday but thought it was my laptop.'],
  [TOM, 'I can look at it tomorrow before 9:00. Is the room free then?'],
  [NURIA, 'Yes, nobody is in there until 10:00.'],
];
export function responsesTo(threadId: string): ThreadResponseView[] {
  return REPLIES.map(([who, body], i) => ({
    id: uuid(900 + i),
    threadId,
    author: author(who),
    createdAt: ago([20, 0.6, 0.4][i] ?? 1),
    edited: null,
    body: text(body),
    mentionNames: {},
    isDeleted: false,
    reactions: [],
    canReact: true,
    attachments: [],
    removedAttachments: [],
    canEdit: false,
    canDelete: false,
  }));
}

// Who each Thread is shared with, changed by the header variants. A reload resets it.
export type Share = { who: Person; by: Person; at: string; canUnshare: boolean };
let shares: Record<string, Share[]> = Object.fromEntries(
  SEEDS.map((s) => [
    uuid(s.id),
    s.shared.map(({ who, by, at }) => ({
      who,
      by,
      at: ago(at),
      // The person who started the Thread, whoever shared it, or the person themself.
      canUnshare: who === VIEWER || by === VIEWER || s.by === VIEWER,
    })),
  ]),
);
const listeners = new Set<() => void>();
const publish = (threadId: string, next: Share[]) => {
  shares = { ...shares, [threadId]: next };
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const NONE: Share[] = [];
export function useShares(threadId: string) {
  const list = useSyncExternalStore(subscribe, () => shares[threadId] ?? NONE);
  return {
    /** The viewer first, then in the order they were added. */
    list: [...list].sort((a, b) => Number(b.who === VIEWER) - Number(a.who === VIEWER)),
    candidates: EVERYONE.filter((p) => !list.some((s) => s.who.staffId === p.staffId)),
    add: (who: Person) =>
      publish(threadId, [...list, { who, by: VIEWER, at: ago(0), canUnshare: true }]),
    remove: (who: Person) =>
      publish(
        threadId,
        list.filter((s) => s.who.staffId !== who.staffId),
      ),
  };
}
export type Shares = ReturnType<typeof useShares>;
