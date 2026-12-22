// THROWAWAY (#243), surface 4: what Ping asks before posting a Mention of someone outside.
import { type ReactNode, useId, useState } from 'react';
import { StaffAvatar } from '#/components/StaffAvatar';
import { Button } from '#/components/ui/button';
import { Checkbox } from '#/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '#/components/ui/radio-group';
import type { Person } from './fake-data';

export type MentionDialogProps = {
  people: Person[];
  channelName: string;
  onCancel?(): void;
  /** The people to add; the rest get one Ping. */
  onSend?(add: Person[]): void;
};
const first = (p: Person) => p.name.split(' ')[0] ?? p.name;
const asStaff = (p: Person) => ({ id: p.staffId, name: p.name });

/** Who is set to "add": everyone, at first. */
function useChoices(people: Person[]) {
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  return {
    adding: people.filter((p) => !out.has(p.staffId)),
    isAdding: (p: Person) => !out.has(p.staffId),
    set: (p: Person, add: boolean) =>
      setOut((now) => {
        const next = new Set(now);
        if (add) next.delete(p.staffId);
        else next.add(p.staffId);
        return next;
      }),
  };
}

function Heading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <h2 className="font-heading text-lg leading-tight font-bold text-balance [overflow-wrap:anywhere]">
        {title}
      </h2>
      <p className="text-sm text-muted-foreground">{children}</p>
    </div>
  );
}
const FOOTER = 'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end';

/** 1: one person is a question answered by its buttons; several are a list to tick. */
export function MentionAsk({ people, channelName, onCancel, onSend }: MentionDialogProps) {
  const choices = useChoices(people);
  const [only] = people;
  if (people.length === 1 && only) {
    return (
      <div className="grid gap-6">
        <Heading title={`Add ${only.name} to this Thread?`}>
          {first(only)} isn’t in {channelName}. Once added, they can respond here and get Pings for
          what follows. Otherwise they get one Ping, for this Mention.
        </Heading>
        <div className={FOOTER}>
          <Button variant="ghost" className="sm:mr-auto" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="outline" onClick={() => onSend?.([])}>
            Send without adding
          </Button>
          <Button data-main onClick={() => onSend?.([only])}>
            Add and send
          </Button>
        </div>
      </div>
    );
  }
  const count = choices.adding.length;
  return (
    <div className="grid min-h-0 gap-5">
      <Heading title="Add them to this Thread?">
        These people aren’t in {channelName}. Tick who can respond here and get Pings for what
        follows. Anyone else gets one Ping, for this Mention.
      </Heading>
      <ul className="-mx-2 max-h-[18.75rem] overflow-y-auto">
        {people.map((p) => (
          <li key={p.staffId}>
            {/* biome-ignore lint/a11y/noLabelWithoutControl: the Checkbox inside is the control */}
            <label className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-accent max-md:py-2.5">
              <Checkbox
                checked={choices.isAdding(p)}
                onCheckedChange={(add) => choices.set(p, add)}
              />
              <StaffAvatar staff={asStaff(p)} size="sm" />
              <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className={FOOTER}>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button data-main onClick={() => onSend?.(choices.adding)}>
          {count === 0 ? 'Send without adding' : `Add ${count} and send`}
        </Button>
      </div>
    </div>
  );
}

function AddOrNot({
  person,
  add,
  onChange,
}: {
  person: Person;
  add: boolean;
  onChange(add: boolean): void;
}) {
  const id = useId();
  return (
    <RadioGroup
      aria-label={person.name}
      value={add ? 'add' : 'skip'}
      onValueChange={(value) => onChange(value === 'add')}
      className="flex w-auto shrink-0 gap-0.5 rounded-lg bg-muted p-0.5"
    >
      {(['add', 'skip'] as const).map((value) => (
        <label
          key={value}
          htmlFor={`${id}-${value}`}
          className="relative cursor-pointer rounded-md px-2.5 py-1 text-small font-medium text-muted-foreground has-data-checked:bg-background has-data-checked:text-foreground has-data-checked:shadow-xs has-focus-visible:ring-3 has-focus-visible:ring-ring/30 max-md:py-2"
        >
          <RadioGroupItem id={`${id}-${value}`} value={value} className="absolute opacity-0" />
          {value === 'add' ? 'Add' : 'Don’t add'}
        </label>
      ))}
    </RadioGroup>
  );
}

/** 2: the same rows for one or several, each with Add or Don't add and what it means. */
export function MentionRows({ people, channelName, onCancel, onSend }: MentionDialogProps) {
  const choices = useChoices(people);
  return (
    <div className="grid min-h-0 gap-5">
      <Heading title={`Not in ${channelName}`}>
        {people.length === 1
          ? 'You Mentioned someone who can’t respond here yet. Add them to this Thread?'
          : `You Mentioned ${people.length} people who can’t respond here yet. Add them to this Thread?`}
      </Heading>
      <ul className="max-h-80 divide-y overflow-y-auto border-y">
        {people.map((p) => (
          <li key={p.staffId} className="flex items-center gap-3 py-3">
            <StaffAvatar staff={asStaff(p)} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="font-medium [overflow-wrap:anywhere]">{p.name}</p>
              <p className="text-xs text-muted-foreground">
                {choices.isAdding(p) ? 'Every new Ping' : 'One Ping only'}
              </p>
            </div>
            <AddOrNot
              person={p}
              add={choices.isAdding(p)}
              onChange={(add) => choices.set(p, add)}
            />
          </li>
        ))}
      </ul>
      <div className={FOOTER}>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={() => onSend?.(choices.adding)}>Send</Button>
      </div>
    </div>
  );
}
