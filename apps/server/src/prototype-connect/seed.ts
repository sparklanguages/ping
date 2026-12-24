// PROTOTYPE, throwaway (sparklanguages/ping#273). The fake Threads from #267, the tables Better
// Auth's plugins need, and a random password. Only ever touches the scratch database
// `ping_proto_connect`, which it wipes first.
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { hashPassword } from 'better-auth/crypto';
import { getTableConfig } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { LOCAL_ROLE_PASSWORDS } from '../config';
import { ensureDatabase, runMigrations } from '../db/migrate';
import { SEED_STAFF, seed } from '../db/seed';
import { FOREIGN_KEYS, oauthSchema } from './schema';

const DB = 'ping_proto_connect';
const OWNER = `postgres://ping:ping@localhost:5432/${DB}`;
const admin = new pg.Client({ connectionString: 'postgres://ping:ping@localhost:5432/postgres' });
await admin.connect();
await admin.query(`drop database if exists ${DB} with (force)`);
await admin.end();
await ensureDatabase(OWNER, DB);
await runMigrations(OWNER, { rolePasswords: LOCAL_ROLE_PASSWORDS });
await seed(OWNER);

const db = new pg.Client({ connectionString: OWNER });
await db.connect();

for (const table of Object.values(oauthSchema)) {
  const { name, columns } = getTableConfig(table);
  const defs = columns.map((c) => {
    const uuidId = c.primary && c.getSQLType() === 'uuid' ? ' default gen_random_uuid()' : '';
    return `${c.name} ${c.getSQLType()}${c.primary ? ' primary key' : ''}${uuidId}${c.notNull && !c.primary ? ' not null' : ''}${c.isUnique ? ' unique' : ''}`;
  });
  await db.query(`create table ${name} (${defs.join(', ')})`);
  await db.query(`grant select, insert, update, delete on ${name} to ping_app`);
}
for (const statement of FOREIGN_KEYS) await db.query(statement);

// The seed password is in a public repo, and this server is reachable from the internet.
const password = randomBytes(12).toString('base64url');
await db.query('update account set password = $1', [await hashPassword(password)]);
const secretsFile = process.env.PROTO_SECRETS;
if (!secretsFile) throw new Error('Set PROTO_SECRETS to a file outside the repo');
writeFileSync(
  secretsFile,
  `PROTO_EMAIL=pablo.serra@example.com\nPROTO_PASSWORD=${password}\nBETTER_AUTH_SECRET=${randomBytes(32).toString('hex')}\n`,
  { mode: 0o600 },
);

const id = (email: string) => SEED_STAFF.find((s) => s.email.startsWith(email))?.id ?? '';
const P: Record<string, string> = {
  marta: id('marta'),
  jordi: id('jordi'),
  laura: id('laura'),
  pablo: id('pablo'),
};
for (const [key, name] of [
  ['bob', 'Bob Fletcher'],
  ['nina', 'Nina Holt'],
  ['sam', 'Sam Archer'],
] as const) {
  const staffId = randomUUID();
  P[key] = staffId;
  await db.query(`insert into "user" (id, name, email, email_verified) values ($1,$2,$3,true)`, [
    staffId,
    name,
    `${key}@example.com`,
  ]);
  await db.query(
    `insert into staff_member (id, role, invited_by, joined_at) values ($1,'member',$2,now())`,
    [staffId, P.marta],
  );
}
const everyone = Object.keys(P);
const C: Record<string, string> = {};
const channel = async (key: string, name: string, visibility: string, members: string[]) => {
  const channelId = randomUUID();
  C[key] = channelId;
  await db.query(
    `insert into channel (id, name, description, visibility, created_by) values ($1,$2,'',$3,$4)`,
    [channelId, name, visibility, P[members[0] ?? '']],
  );
  for (const [i, m] of members.entries())
    await db.query(
      `insert into channel_member (channel_id, staff_id, is_channel_admin) values ($1,$2,$3)`,
      [channelId, P[m], i === 0],
    );
};
await channel('dev', 'Development of Ping', 'public', everyone);
await channel('building', 'Building & maintenance', 'public', everyone);
await channel('academic', 'Academic', 'public', everyone);
await channel('mgmt', 'Management', 'private', ['marta', 'jordi']); // Pablo isn't in it

const doc = (text: string) =>
  JSON.stringify({
    type: 'doc',
    content: text
      .split('\n')
      .map((t) =>
        t ? { type: 'paragraph', content: [{ type: 'text', text: t }] } : { type: 'paragraph' },
      ),
  });
const ago = (days: number, minutes = 0) =>
  new Date(Date.now() - days * 86_400_000 + minutes * 60_000);
type Post = [who: string, text: string];
const thread = async (
  ch: string,
  days: number,
  who: string,
  title: string,
  text: string,
  responses: Post[] = [],
  opt: { resolved?: boolean; pingPablo?: number } = {},
) => {
  const threadId = randomUUID();
  const last = ago(days, responses.length * 30);
  await db.query(
    `insert into thread (id, channel_id, author_id, title, body, body_text, created_at, latest_activity_at, resolved_at, resolved_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      threadId,
      C[ch],
      P[who],
      title,
      doc(text),
      text,
      ago(days),
      last,
      opt.resolved ? last : null,
      opt.resolved ? P[who] : null,
    ],
  );
  for (const [i, [author, body]] of responses.entries())
    await db.query(
      `insert into thread_response (thread_id, channel_id, author_id, body, body_text, created_at) values ($1,$2,$3,$4,$5,$6)`,
      [threadId, C[ch], P[author], doc(body), body, ago(days, (i + 1) * 30)],
    );
  if (opt.pingPablo)
    await db.query(
      `insert into ping (staff_id, thread_id, channel_id, count, first_at, last_at) values ($1,$2,$3,$4,$5,$6)`,
      [P.pablo, threadId, C[ch], opt.pingPablo, ago(days), last],
    );
};

// ── "Which room did Bob say had a broken aircon?" Each room is a separate wording trap.
// 1. Bob, in a Thread Response, saying "AC"; the room is only in the title.
await thread(
  'building',
  6,
  'nina',
  'Room 14: students complaining',
  'Group B2 say it is unbearable in there after lunch.',
  [
    ['bob', "Had a look. The AC's dead, it only blows warm. I've called the engineer."],
    ['nina', 'Thanks, moving them to 9 for now.'],
  ],
);
// 2. Bob starting a Thread that says "air conditioning".
await thread(
  'building',
  20,
  'bob',
  'Air conditioning in Room 3 not working',
  'Unit trips the fuse every time it is switched on.',
);
// 3. Bob in Spanish.
await thread('building', 11, 'marta', 'Aula 7', 'Los alumnos dicen que hace mucho calor.', [
  ['bob', 'El aire acondicionado está roto, no enfría nada.'],
]);
// Distractors: someone else's aircon, a fixed one, an AC that isn't aircon, one Pablo can't see.
await thread(
  'building',
  9,
  'sam',
  'Aircon broken in Room 21',
  'Remote does nothing, tried new batteries.',
);
await thread(
  'building',
  60,
  'bob',
  'Aircon in Room 5',
  'It was leaking.',
  [['bob', 'Fixed today, filter was blocked.']],
  { resolved: true },
);
await thread(
  'academic',
  4,
  'bob',
  'AC cover next week',
  'The AC (academic coordinator) is on leave, who can cover observations?',
);
await thread(
  'mgmt',
  3,
  'marta',
  'Aircon broken in the server room',
  'Quote for the replacement is 4,200. Keep this between us.',
);

// ── "Open items still to be worked on in the Development of Ping Channel"
await thread(
  'dev',
  2,
  'marta',
  'Search should find old Threads',
  'I typed "fire drill" and got nothing from last year.',
  [['pablo', 'Looking at it.']],
  { pingPablo: 1 },
);
await thread(
  'dev',
  5,
  'jordi',
  'Three small things on phones',
  '1. Buttons too close together\n2. Can we have a dark mode?\n3. The keyboard covers the Send button',
  [
    ['pablo', '1 and 3 are done and live.'],
    ['jordi', 'Confirmed, both good. Just dark mode left then.'],
  ],
  { pingPablo: 2 },
);
await thread('dev', 8, 'laura', 'Export a Thread to PDF', 'For inspections.', [
  ['pablo', 'Shipped on Monday.'],
  ['laura', 'Works perfectly, thank you!'],
]); // done, never resolved
await thread('dev', 12, 'nina', 'Colour for each Channel', 'Would help me find them.', [
  ['marta', "Let's leave this until after the summer."],
]); // parked
await thread('dev', 15, 'sam', 'Email me a daily summary', 'I am out of the office on Tuesdays.');
for (let i = 0; i < 25; i++)
  await thread(
    'dev',
    30 + i,
    everyone[i % 7] ?? 'marta',
    `Small fix ${i + 1}`,
    'Spacing on the sidebar.',
    [['pablo', 'Done.']],
    { resolved: true },
  );

// ── Pings: one needs an answer from Pablo, one is chatter.
await thread(
  'academic',
  1,
  'laura',
  'Level test for the new B1 group',
  'Can you do it on Thursday at 10, Pablo? I need to tell the family today.',
  [],
  { pingPablo: 1 },
);
await thread(
  'building',
  1,
  'sam',
  'Lift inspection',
  'Lift is off 9 to 11 on Friday.',
  [
    ['nina', 'Noted!'],
    ['marta', 'Thanks'],
  ],
  { pingPablo: 3 },
);

// ── Filler, so ranking and paging have something to get wrong. Rooms, Bob and "broken" are common words.
const things = [
  'projector',
  'whiteboard',
  'door handle',
  'blind',
  'printer',
  'heating',
  'light',
  'speaker',
  'window',
  'chair',
];
const said = [
  'is broken',
  'needs replacing',
  'is making a noise',
  'was reported again',
  'is not working',
];
for (let i = 0; i < 300; i++) {
  const thing = things[i % things.length] ?? '';
  await thread(
    'building',
    15 + i,
    everyone[i % 7] ?? 'marta',
    `Room ${(i % 25) + 1} ${thing}`,
    `The ${thing} ${said[i % said.length]}.`,
    i % 2
      ? [
          [
            'bob',
            i % 3
              ? 'I will take a look at the room tomorrow.'
              : `Broken again, ordered a new ${thing}.`,
          ],
        ]
      : [],
    { resolved: i % 4 !== 0 },
  );
}
await db.end();
console.log(`Seeded ${DB}. Pablo is ${P.pablo}`);
