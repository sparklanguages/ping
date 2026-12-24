import { describe, expect, it } from 'vitest';
import { clientKey } from './request-bodies';

describe('clientKey', () => {
  it('counts each IPv4 address apart', () => {
    expect(clientKey('192.0.2.1')).toBe('192.0.2.1');
    expect(clientKey('::ffff:192.0.2.1')).toBe('::ffff:192.0.2.1');
  });

  it('counts the IPv6 addresses of one /64 together, however they’re written', () => {
    const key = clientKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    expect(clientKey('2001:DB8:1:2::1')).toBe(key);
    expect(clientKey('2001:0db8:0001:0002::')).toBe(key);
    expect(clientKey('2001:db8:1:3::1')).not.toBe(key);
    expect(clientKey('2001:db8::1')).toBe(clientKey('2001:db8:0:0:5::'));
  });
});
