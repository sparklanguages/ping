// Resolving and reopening a Thread (product.md › Resolve and reopen). Each posts a Thread
// Response by whoever did it, so the people following the Thread see what happened.
import { z } from 'zod';
import type { RichTextBlock, RichTextDoc } from './rich-text';

export const RESOLVE_REASON_MAX = 2000;

/**
 * PUT …/threads/:threadId/resolved: resolve a Thread, with an optional reason. A reason of
 * only spaces counts as none.
 */
export const resolveThreadBody = z.object({
  reason: z
    .string()
    .trim()
    .max(RESOLVE_REASON_MAX, `Keep the reason to ${RESOLVE_REASON_MAX} characters or fewer.`)
    .optional()
    .transform((reason) => (reason ? reason : undefined)),
});
export type ResolveThreadBody = z.input<typeof resolveThreadBody>;

function paragraph(text: string): RichTextBlock {
  return { type: 'paragraph', content: [{ type: 'text', text }] };
}

/**
 * The Thread Response resolving posts: "Resolved by <name>." with no reason, or "Resolved
 * by <name>:" followed by the reason, one paragraph per line of it.
 */
export function resolvedMessage(name: string, reason: string | undefined): RichTextDoc {
  const lines = (reason ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const [first, ...rest] = lines;
  if (first === undefined) return { type: 'doc', content: [paragraph(`Resolved by ${name}.`)] };
  return {
    type: 'doc',
    content: [paragraph(`Resolved by ${name}: ${first}`), ...rest.map(paragraph)],
  };
}

/** The Thread Response reopening posts. */
export function reopenedMessage(name: string): RichTextDoc {
  return { type: 'doc', content: [paragraph(`Reopened by ${name}`)] };
}
