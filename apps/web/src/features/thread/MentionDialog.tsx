import type { MentionChoices, OutsidePerson } from '@ping/shared';
import { type ReactNode, useRef, useState } from 'react';
import { StaffAvatar } from '#/components/StaffAvatar';
import { Button } from '#/components/ui/button';
import { Checkbox } from '#/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog';
import { firstName } from './first-name';
import { saveAsking } from './mention-ask';
import type { ThreadChannel } from './thread-channel';

/** What the save is called in its form, so the dialog's buttons say the same. */
type Verb = 'send' | 'start' | 'save';

const WITHOUT_ADDING: Record<Verb, string> = {
  send: 'Send without adding',
  start: 'Start without adding',
  save: 'Save without adding',
};

/**
 * For a form that saves a post: `save` sends it, and asks in `dialog` about anyone it
 * Mentions who is in neither the Channel nor the Thread. Render `dialog` in the form's
 * component. `save` gives null when they cancel: nothing was posted and the form is as it was.
 */
export function useMentionDialog({
  channel,
  verb,
  editorId,
}: {
  /** Undefined until the Channel has loaded. */
  channel: ThreadChannel | undefined;
  verb: Verb;
  /** The control that takes focus when the dialog closes: the button that sent it is off. */
  editorId: string;
}): {
  save<T>(send: (mentionChoices: MentionChoices) => Promise<T>): Promise<T | null>;
  dialog: ReactNode;
} {
  const [asking, setAsking] = useState<{
    people: OutsidePerson[];
    answer(add: string[] | null): void;
  } | null>(null);
  const ask = (people: OutsidePerson[]) =>
    new Promise<string[] | null>((resolve) => {
      setAsking({
        people,
        answer: (add) => {
          setAsking(null);
          resolve(add);
        },
      });
    });
  return {
    save: (send) => saveAsking(send, ask),
    dialog: asking ? (
      <MentionDialog
        // Asked again about other people, it starts afresh.
        key={asking.people.map((person) => person.staffId).join()}
        people={asking.people}
        channel={channel}
        verb={verb}
        editorId={editorId}
        onAnswer={asking.answer}
      />
    ) : null,
  };
}

/**
 * Asks whether to add the people a post Mentions to the Thread. One person is a question its
 * buttons answer; several are a list to tick, all ticked at first.
 */
function MentionDialog({
  people,
  channel,
  verb,
  editorId,
  onAnswer,
}: {
  people: OutsidePerson[];
  channel: ThreadChannel | undefined;
  verb: Verb;
  editorId: string;
  /** The people to add, or null to cancel. */
  onAnswer(add: string[] | null): void;
}) {
  const main = useRef<HTMLButtonElement>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const adding = people.map((p) => p.staffId).filter((staffId) => !skipped.has(staffId));
  const only = people.length === 1 ? people[0] : undefined;
  const channelName = channel?.name ?? 'this Channel';
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onAnswer(null);
      }}
    >
      <DialogContent
        initialFocus={main}
        finalFocus={() => document.getElementById(editorId)}
        className={only ? undefined : 'gap-5'}
      >
        <DialogHeader>
          <DialogTitle className="text-balance [overflow-wrap:anywhere]">
            {only ? `Add ${only.name} to this Thread?` : 'Add them to this Thread?'}
          </DialogTitle>
          <DialogDescription>
            {channel?.visibility === 'private'
              ? only
                ? `${firstName(only.name)} isn’t in ${channelName}, which is Private. Once added, they can read this Thread, respond here and get Pings for what follows. Otherwise they won’t be notified.`
                : `These people aren’t in ${channelName}, which is Private. Tick who can read this Thread, respond here and get Pings for what follows. Anyone else won’t be notified.`
              : only
                ? `${firstName(only.name)} isn’t in ${channelName}. Once added, they can respond here and get Pings for what follows. Otherwise they get one Ping, for this Mention.`
                : `These people aren’t in ${channelName}. Tick who can respond here and get Pings for what follows. Anyone else gets one Ping, for this Mention.`}
          </DialogDescription>
        </DialogHeader>
        {only ? null : (
          <ul className="-mx-2 max-h-[min(18.75rem,40dvh)] overflow-y-auto">
            {people.map(({ staffId, name }) => (
              <li key={staffId}>
                {/* biome-ignore lint/a11y/noLabelWithoutControl: the Checkbox inside is the control */}
                <label className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-accent max-md:py-2.5">
                  <Checkbox
                    checked={!skipped.has(staffId)}
                    onCheckedChange={(add) => {
                      setSkipped((before) => {
                        const next = new Set(before);
                        if (add) next.delete(staffId);
                        else next.add(staffId);
                        return next;
                      });
                    }}
                  />
                  <StaffAvatar staff={{ id: staffId, name }} size="sm" />
                  <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {only ? (
          <DialogFooter>
            <Button variant="ghost" className="sm:mr-auto" onClick={() => onAnswer(null)}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => onAnswer([])}>
              {WITHOUT_ADDING[verb]}
            </Button>
            <Button ref={main} onClick={() => onAnswer([only.staffId])}>
              Add and {verb}
            </Button>
          </DialogFooter>
        ) : (
          <DialogFooter>
            <Button variant="outline" onClick={() => onAnswer(null)}>
              Cancel
            </Button>
            <Button ref={main} onClick={() => onAnswer(adding)}>
              {adding.length === 0 ? WITHOUT_ADDING[verb] : `Add ${adding.length} and ${verb}`}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
