import { describe, expect, it } from 'vitest';
import { RESOLVE_REASON_MAX, reopenedMessage, resolvedMessage, resolveThreadBody } from './resolve';
import { extractBodyText, richTextDoc } from './rich-text';

describe('resolveThreadBody', () => {
  it('takes a reason, trimmed', () => {
    expect(resolveThreadBody.parse({ reason: '  Fixed the cable. ' })).toEqual({
      reason: 'Fixed the cable.',
    });
  });

  it.each([
    ['no reason', {}],
    ['an empty reason', { reason: '' }],
    ['a reason of only spaces', { reason: '  \n ' }],
  ])('treats %s as none', (_name, input) => {
    expect(resolveThreadBody.parse(input)).toEqual({ reason: undefined });
  });

  it('refuses a reason over the limit, in plain English', () => {
    const result = resolveThreadBody.safeParse({ reason: 'x'.repeat(RESOLVE_REASON_MAX + 1) });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      `Keep the reason to ${RESOLVE_REASON_MAX} characters or fewer.`,
    );
  });
});

describe('resolvedMessage', () => {
  it('says who resolved it, with no reason', () => {
    expect(resolvedMessage('Marta Soler', undefined)).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Resolved by Marta Soler.' }] },
      ],
    });
  });

  it('puts the reason after who resolved it', () => {
    expect(extractBodyText(resolvedMessage('Marta Soler', 'Fixed the cable.'))).toBe(
      'Resolved by Marta Soler: Fixed the cable.',
    );
  });

  it('gives each line of the reason its own paragraph, skipping blank ones', () => {
    expect(resolvedMessage('Marta Soler', 'Fixed the cable.\n\nTested it twice.')).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Resolved by Marta Soler: Fixed the cable.' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'Tested it twice.' }] },
      ],
    });
  });

  it('passes the allowlist', () => {
    const doc = resolvedMessage('Marta Soler', 'Fixed it.\nTested.');
    expect(richTextDoc.parse(doc)).toEqual(doc);
  });
});

describe('reopenedMessage', () => {
  it('says who reopened it', () => {
    const doc = reopenedMessage('Jordi Puig');
    expect(extractBodyText(doc)).toBe('Reopened by Jordi Puig');
    expect(richTextDoc.parse(doc)).toEqual(doc);
  });
});
