import { describe, expect, it } from 'vitest';
import { followUrl, openBox, typeInBox } from './channel-filter-text';

const opened = openBox({ key: 'opened', find: '', write: undefined });
/** "t", "te" and "tea" typed before the URL has moved. */
const typing = typeInBox(typeInBox(typeInBox(opened, 't', 1), 'te', 2), 'tea', 3);

describe('followUrl', () => {
  it('keeps what’s typed when the box’s own writes arrive late, one by one', () => {
    const first = followUrl(typing, { key: 'a', find: 't', write: 1 });
    expect(first.text).toBe('tea');
    const next = followUrl(typeInBox(first, 'teac', 4), { key: 'b', find: 'te', write: 2 });
    expect(next.text).toBe('teac');
    expect(followUrl(next, { key: 'c', find: 'teac', write: 4 }).text).toBe('teac');
  });

  it('takes the URL’s text when something else moved it, even mid-typing', () => {
    const link = followUrl(typing, { key: 'link', find: '', write: undefined });
    expect(link.text).toBe('');
    // A write the link overtook no longer counts as on its way.
    expect(followUrl(link, { key: 'a', find: 'te', write: 2 }).text).toBe('te');
  });

  it('takes the URL’s text on Back to an entry the box once wrote', () => {
    const written = followUrl(typing, { key: 'c', find: 'tea', write: 3 });
    const link = followUrl(written, { key: 'link', find: '', write: undefined });
    expect(followUrl(link, { key: 'c', find: 'tea', write: 3 }).text).toBe('tea');
  });

  it('takes the URL’s text on Back to such an entry while newer writes are on their way', () => {
    const written = followUrl(typing, { key: 'c', find: 'tea', write: 3 });
    const cleared = typeInBox(written, '', 4);
    expect(followUrl(cleared, { key: 'c', find: 'tea', write: 3 }).text).toBe('tea');
  });
});
