// Mentions (product.md › Mentions). A Mention node stores the Staff member's ID, so the
// server rebuilds the `mention` rows from the body on every save, and the people an edit
// adds are the only ones it Pings.
import { z } from 'zod';
import { limitedList } from './limited-list';
import type { RichTextBlock, RichTextDoc, RichTextInline, RichTextListItem } from './rich-text';

/** Someone the @ picker offers: an active Staff member, in the Channel or not. */
export type MentionCandidate = {
  staffId: string;
  name: string;
  /** Whether they're in the Channel. Someone who isn't may be added to the Thread instead. */
  isMember: boolean;
};

export type MentionCandidateList = { candidates: MentionCandidate[] };

const staffIds = limitedList(z.uuid({ error: 'That isn’t a Staff member.' }).toLowerCase(), {
  max: 1_000,
  tooMany: 'Choose for 1,000 people or fewer.',
}).default([]);

/**
 * What to do with the newly Mentioned people who are in neither the Channel nor the Thread:
 * `add` shares the Thread with them, `dontAdd` only Pings them for this Mention, or not at
 * all in a Private channel, where they can't read the Thread. A save that leaves one of them
 * out is refused with MENTION_OUTSIDE and saves nothing. Anyone here who
 * isn't one of them is ignored.
 */
export const mentionChoices = z
  .object({ add: staffIds, dontAdd: staffIds })
  .default({ add: [], dontAdd: [] });
export type MentionChoices = z.infer<typeof mentionChoices>;

/** The error code of a save that Mentions people with no choice made for them. */
export const MENTION_OUTSIDE = 'mention_outside';

/** Someone a save asks about: Mentioned, and in neither the Channel nor the Thread. */
export type OutsidePerson = { staffId: string; name: string };

/**
 * The current name of everyone Mentioned in a body, by Staff ID, so a rename never leaves
 * an old name behind.
 */
export type MentionNames = Record<string, string>;

/**
 * Everyone Mentioned in a body, once each, in the order they first appear. IDs are
 * lower-cased, as Postgres writes a uuid.
 */
export function mentionedStaffIds(doc: RichTextDoc): string[] {
  const found = new Set<string>();
  const inlines = (nodes: readonly RichTextInline[] | undefined) => {
    for (const node of nodes ?? []) {
      if (node.type === 'mention') found.add(node.attrs.id.toLowerCase());
    }
  };
  const blocks = (nodes: readonly (RichTextBlock | RichTextListItem)[] | undefined) => {
    for (const node of nodes ?? []) {
      switch (node.type) {
        case 'paragraph':
        case 'heading':
        case 'codeBlock':
          inlines(node.content);
          break;
        case 'blockquote':
        case 'bulletList':
        case 'orderedList':
        case 'listItem':
          blocks(node.content);
          break;
      }
    }
  };
  blocks(doc.content);
  return [...found];
}

/**
 * A copy of a body with each Mention showing the person's current name, so an edit starts
 * from, and saves into `body_text`, the name people go by now. A Mention with no entry in
 * `names` keeps the name it was made with.
 */
export function withCurrentMentionNames(doc: RichTextDoc, names: MentionNames): RichTextDoc {
  const inline = (node: RichTextInline): RichTextInline => {
    if (node.type !== 'mention') return node;
    const name = names[node.attrs.id.toLowerCase()];
    return name === undefined ? node : { ...node, attrs: { ...node.attrs, label: name } };
  };
  const block = (node: RichTextBlock): RichTextBlock => {
    switch (node.type) {
      case 'paragraph':
      case 'heading':
      case 'codeBlock':
        return node.content ? { ...node, content: node.content.map(inline) } : node;
      case 'blockquote':
        return node.content ? { ...node, content: node.content.map(block) } : node;
      case 'bulletList':
      case 'orderedList':
        return node.content ? { ...node, content: node.content.map(listItem) } : node;
    }
  };
  const listItem = (node: RichTextListItem): RichTextListItem =>
    node.content ? { ...node, content: node.content.map(block) } : node;
  return doc.content ? { ...doc, content: doc.content.map(block) } : doc;
}

export type MentionChanges = { added: string[]; removed: string[] };

/**
 * How a save changes who is Mentioned: `added` are the newly Mentioned, the only people
 * an edit Pings; `removed` lose their Mention.
 */
export function mentionChanges(
  before: readonly string[],
  after: readonly string[],
): MentionChanges {
  const was = new Set(before);
  const now = new Set(after);
  return {
    added: after.filter((id) => !was.has(id)),
    removed: before.filter((id) => !now.has(id)),
  };
}
