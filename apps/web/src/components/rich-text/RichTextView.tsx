// Reads a rich-text body (ProseMirror JSON on the allowlist, ADR 0003) as React elements.
// Never HTML: every node becomes a known element, and a link the server would refuse
// renders as plain text.
import {
  isAllowedLinkHref,
  type MentionNames,
  type RichTextBlock,
  type RichTextDoc,
  type RichTextInline,
  type RichTextListItem,
  type RichTextMark,
} from '@ping/shared';
import { useRouter } from '@tanstack/react-router';
import { Fragment, type MouseEvent, type ReactNode } from 'react';
import { cn } from '#/lib/utils';
import { appOrigins, inAppPath, isAppPath } from './in-app-link';
import { PROSE } from './prose';

/** How a body shows its Mentions. */
type Mentions = {
  names: MentionNames;
  render: ((person: { staffId: string; name: string }) => ReactNode) | undefined;
};

export function RichTextView({
  doc,
  mentionNames,
  renderMention,
  className,
}: {
  doc: RichTextDoc;
  /** The current name of everyone Mentioned, so a rename shows everywhere. */
  mentionNames: MentionNames;
  /** Shows a Mention its own way, or returns null to leave it as an ordinary one. */
  renderMention?: Mentions['render'];
  className?: string;
}) {
  const mentions = { names: mentionNames, render: renderMention };
  return <div className={cn(PROSE, className)}>{blocks(doc.content, mentions)}</div>;
}

// Headings render two levels down: the page and the Thread title sit above them.
const HEADING = { 1: 'h3', 2: 'h4', 3: 'h5' } as const;

function blocks(
  nodes: readonly (RichTextBlock | RichTextListItem)[] | undefined,
  mentions: Mentions,
): ReactNode[] {
  return (nodes ?? []).map((node, index) => block(node, `${node.type}-${index}`, mentions));
}

function block(node: RichTextBlock | RichTextListItem, key: string, mentions: Mentions): ReactNode {
  switch (node.type) {
    case 'paragraph':
      // An empty paragraph keeps its line, as it did in the editor.
      return <p key={key}>{node.content?.length ? inlines(node.content, mentions) : <br />}</p>;
    case 'heading': {
      const Tag = HEADING[node.attrs.level];
      return (
        <Tag key={key} data-level={node.attrs.level} className="font-bold">
          {inlines(node.content, mentions)}
        </Tag>
      );
    }
    case 'codeBlock':
      return (
        <pre key={key}>
          <code>{inlines(node.content, mentions)}</code>
        </pre>
      );
    case 'blockquote':
      return <blockquote key={key}>{blocks(node.content, mentions)}</blockquote>;
    case 'bulletList':
      return <ul key={key}>{blocks(node.content, mentions)}</ul>;
    case 'orderedList':
      return (
        <ol key={key} start={node.attrs?.start ?? undefined}>
          {blocks(node.content, mentions)}
        </ol>
      );
    case 'listItem':
      return <li key={key}>{blocks(node.content, mentions)}</li>;
  }
}

function inlines(nodes: readonly RichTextInline[] | undefined, mentions: Mentions): ReactNode[] {
  return (nodes ?? []).map((node, index) => inline(node, `${node.type}-${index}`, mentions));
}

function inline(node: RichTextInline, key: string, mentions: Mentions): ReactNode {
  switch (node.type) {
    case 'text':
      return <MarkedText key={key} text={node.text} marks={node.marks ?? []} />;
    case 'hardBreak':
      return <br key={key} />;
    case 'mention': {
      // The Mention stores the ID: show the person's current name, or the name it was made
      // with if the server didn't send one.
      const staffId = node.attrs.id.toLowerCase();
      const name = mentions.names[staffId] ?? node.attrs.label ?? 'someone';
      return (
        <Fragment key={key}>
          {mentions.render?.({ staffId, name }) ?? (
            <span className="font-semibold text-primary">@{name}</span>
          )}
        </Fragment>
      );
    }
  }
}

/** Wraps the text in each of its marks, innermost first. */
function MarkedText({ text, marks }: { text: string; marks: readonly RichTextMark[] }) {
  return marks.reduceRight<ReactNode>((inner, mark) => wrap(mark, inner), text);
}

function wrap(mark: RichTextMark, inner: ReactNode): ReactNode {
  switch (mark.type) {
    case 'bold':
      return <strong>{inner}</strong>;
    case 'italic':
      return <em>{inner}</em>;
    case 'underline':
      return <u>{inner}</u>;
    case 'strike':
      return <s>{inner}</s>;
    case 'code':
      return <code>{inner}</code>;
    case 'link':
      return isAllowedLinkHref(mark.attrs.href) ? (
        <BodyLink href={mark.attrs.href}>{inner}</BodyLink>
      ) : (
        inner
      );
  }
}

/**
 * A link in a body. One to a page of this app opens in place, through the router; any
 * other opens in a new tab. A modified or middle click is left to the browser, so
 * Cmd/Ctrl-click still opens a Ping link in a new tab.
 */
function BodyLink({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const path = inAppPath(href, appOrigins(), (pathname) => isAppPath(router, pathname));
    if (path === null) return;
    event.preventDefault();
    void router.navigate({ href: path });
  };
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" onClick={onClick}>
      {children}
    </a>
  );
}
