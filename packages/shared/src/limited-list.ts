import { z } from 'zod';

/**
 * A list of at most `max` entries, each matching `item`. The length is checked first: zod's
 * own `.max()` runs after every entry, and keeps an issue for each bad one, so a small
 * request could fill the server's memory.
 */
export function limitedList<Item extends z.ZodType>(
  item: Item,
  { max, tooMany, notAList }: { max: number; tooMany: string; notAList?: string },
) {
  return z
    .array(z.custom<z.input<Item>>(), notAList === undefined ? undefined : { error: notAList })
    .max(max, tooMany)
    .pipe(z.array(item));
}
