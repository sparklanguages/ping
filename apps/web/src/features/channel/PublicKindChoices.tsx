import type { PublicKind } from '@ping/shared';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from '#/components/ui/field';
import { RadioGroupItem } from '#/components/ui/radio-group';

/** What the choice is called, in Create channel and the Channel settings. */
export const PUBLIC_KIND_LEGEND = 'Communal or Local?';

/** What each kind of Public channel is called and means. */
export const PUBLIC_KIND: Record<PublicKind, { title: string; hint: string }> = {
  local: {
    title: 'Local',
    hint: 'For one class, team or task. On Browse channels it’s under See local channels.',
  },
  communal: {
    title: 'Communal',
    hint: 'For most Staff members. It’s listed first on Browse channels.',
  },
};

/** The two kinds as cards, inside a RadioGroupField. */
export function PublicKindChoices() {
  return (['local', 'communal'] as const).map((kind) => (
    <FieldLabel key={kind}>
      <Field orientation="horizontal">
        <RadioGroupItem value={kind} />
        <FieldContent>
          <FieldTitle>{PUBLIC_KIND[kind].title}</FieldTitle>
          <FieldDescription>{PUBLIC_KIND[kind].hint}</FieldDescription>
        </FieldContent>
      </Field>
    </FieldLabel>
  ));
}
