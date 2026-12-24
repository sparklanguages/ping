import { SearchIcon, XIcon } from 'lucide-react';
import type { RefObject } from 'react';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';

/** The "Find a Channel" box. Escape and its × clear it, and focus stays in it. */
export function ChannelFilter({
  text,
  onChange,
  onBlur,
  inputRef,
}: {
  text: string;
  onChange(text: string): void;
  onBlur(): void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <search className="relative w-full sm:w-72">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={inputRef}
        aria-label="Find a Channel"
        placeholder="Find a Channel"
        autoComplete="off"
        value={text}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && text !== '') onChange('');
        }}
        className="px-8 max-md:h-10"
      />
      {text === '' ? null : (
        <Button
          variant="ghost"
          size="icon-xs"
          // Centred by a transform, which the button's pressed state would otherwise replace.
          className="absolute top-1/2 right-1.5 -translate-y-1/2 active:not-aria-[haspopup]:-translate-y-1/2"
          aria-label="Clear"
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
        >
          <XIcon aria-hidden="true" />
        </Button>
      )}
    </search>
  );
}
