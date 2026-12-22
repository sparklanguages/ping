import { ChevronDownIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '#/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu';

/** One control over a list: a small button naming the choice, opening its options. */
export function ChoiceMenu({
  label,
  summary,
  children,
}: {
  label: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="max-w-full" />}>
        <span className="text-muted-foreground">{label}:</span>
        {/* A Channel's name can be long. */}
        <span className="max-w-48 truncate">{summary}</span>
        <ChevronDownIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
        </DropdownMenuGroup>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One choice's options, from its labels, with the current one checked. */
export function RadioChoices<T extends string>({
  labels,
  value,
  onChange,
}: {
  labels: Record<T, string>;
  value: T;
  onChange(next: T): void;
}) {
  return (
    <DropdownMenuRadioGroup value={value} onValueChange={(next: T) => onChange(next)}>
      {(Object.keys(labels) as T[]).map((option) => (
        <DropdownMenuRadioItem key={option} value={option}>
          {labels[option]}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}
