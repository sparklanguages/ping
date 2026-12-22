// THROWAWAY (#243): one page for each surface of sitting 2, with every state side by side.

import type { ReactNode } from 'react';
import { Byline } from '#/features/thread/Byline';
import { ThreadResponseComposer } from '#/features/thread/ThreadResponses';
import { SpaceBox, type SpaceLine, type SpaceState } from './ComposerSpaceVariants';
import { EMMA, JORDI, LAURA, MONTSE, NURIA, type Person, TOM, VIEWER } from './fake-data';
import { MentionAsk } from './MentionDialogVariants';
import { type MentionIcon, MentionPill } from './OutsideIconVariants';
import { ShareAvatars } from './ThreadHeaderVariants';

const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;

function Stage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 pt-4 pb-28 md:px-6">
      <h1 className="mb-4 text-lg font-bold">{title}</h1>
      {children}
    </div>
  );
}
function State({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-small text-muted-foreground">{name}</p>
      {children}
    </div>
  );
}

const CASES: [string, Person[]][] = [
  ['One person', [NURIA]],
  ['Several people', [NURIA, TOM, MONTSE]],
];
export function DialogStage({ Dialog }: { Dialog: typeof MentionAsk }) {
  return (
    <div className="grid items-start gap-6 rounded-lg bg-black/50 p-4 md:p-8 lg:grid-cols-2">
      {CASES.map(([name, people]) => (
        <div
          key={name}
          className="mx-auto w-full max-w-md rounded-xl bg-popover p-6 text-sm text-popover-foreground shadow-xl ring-1 ring-foreground/5 dark:ring-foreground/10"
        >
          <Dialog people={people} channelName="Teaching" />
        </div>
      ))}
    </div>
  );
}
export function MentionDialogPage() {
  return (
    <Stage title="Mentioning people who aren’t in the Channel or the Thread">
      <section id="mention-dialog-stage" className="mention-dialog-stage">
        <DialogStage Dialog={MentionAsk} />
      </section>
    </Stage>
  );
}

type MentionLook = typeof MentionIcon;
function Post({ by, hours, children }: { by: Person; hours: number; children: ReactNode }) {
  return (
    <div>
      <Byline
        author={{ ...by, isDeactivated: false }}
        at={new Date(Date.now() - hours * 3_600_000).toISOString()}
      />
      <p className="mt-1 leading-relaxed">{children}</p>
    </div>
  );
}
/** `threadId` differs per variant, so adding someone in one doesn't change the other. */
export function IconStage({ Mention, threadId }: { Mention: MentionLook; threadId: string }) {
  return (
    <div className="max-w-[480px] rounded-lg border bg-background">
      <div className="flex items-center justify-between border-b px-4 py-2.5">
        <span className="font-semibold">Teaching</span>
        <ShareAvatars threadId={threadId} />
      </div>
      <div className="space-y-5 px-4 py-4">
        <Post by={LAURA} hours={26}>
          I am at the dentist until 11:00 on Tuesday. <Mention person={NURIA} threadId={threadId} />{' '}
          could you take the A1 class, or ask <Mention person={TOM} threadId={threadId} />?
        </Post>
        <Post by={JORDI} hours={3}>
          <Mention person={MONTSE} threadId={threadId} /> has the room keys. And{' '}
          <Mention person={VIEWER} threadId={threadId} /> offered to take the first hour.
        </Post>
        <State name="For someone who can’t add people: the tooltip only">
          <Post by={LAURA} hours={1}>
            Thanks! <Mention person={EMMA} threadId={threadId} canAdd={false} /> knows the group
            too.
          </Post>
        </State>
      </div>
    </div>
  );
}
export function OutsideIconPage() {
  return (
    <Stage title="A Mention of someone who isn’t in the Channel or the Thread">
      <section id="outside-icon-stage" className="outside-icon-stage">
        <IconStage Mention={MentionPill} threadId={id(207)} />
      </section>
    </Stage>
  );
}

const SPACES: [string, SpaceState][] = [
  [
    'Not in the Channel or the Thread',
    { channelName: 'Teaching', outside: true, resolvedBy: null, canReopen: false },
  ],
  [
    'Resolved, and you can reopen it',
    { channelName: 'Teaching', outside: false, resolvedBy: JORDI.name, canReopen: true },
  ],
  [
    'Resolved, and you can’t reopen it',
    { channelName: 'Teaching', outside: false, resolvedBy: JORDI.name, canReopen: false },
  ],
  [
    'Resolved, and you’re not in the Channel or the Thread',
    { channelName: 'Teaching', outside: true, resolvedBy: JORDI.name, canReopen: false },
  ],
];
export function SpaceStage({ Space }: { Space: typeof SpaceLine }) {
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      {SPACES.map(([name, state], i) => (
        <State key={name} name={name}>
          <div className="max-w-[480px] overflow-hidden rounded-lg border bg-background">
            <div className="px-4 pt-3 pb-4 md:px-5">
              <Byline
                author={{ ...LAURA, isDeactivated: false }}
                at={new Date(Date.now() - 3_600_000).toISOString()}
              />
              <p className="mt-1">Thanks for saying. I had the same on Monday.</p>
            </div>
            <div className="border-t px-4 py-3 md:px-5">
              <Space
                {...state}
                composer={
                  <ThreadResponseComposer
                    channelId={id(103)}
                    threadId={id(210 + i)}
                    staffMemberId={VIEWER.staffId}
                    locked={false}
                    resting={false}
                    onLocked={() => {}}
                    onSent={() => {}}
                  />
                }
              />
            </div>
          </div>
        </State>
      ))}
    </div>
  );
}
export function ComposerSpacePage() {
  return (
    <Stage title="Where the composer goes, when you can’t respond">
      <section id="composer-space-stage" className="composer-space-stage">
        <SpaceStage Space={SpaceBox} />
      </section>
    </Stage>
  );
}
