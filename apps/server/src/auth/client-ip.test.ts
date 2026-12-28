import { describe, expect, it } from 'vitest';
import { clientIp, clientKey } from './client-ip';

describe('clientIp', () => {
  it('reads Fly-Client-IP, which Fly sets and clients cannot', () => {
    expect(clientIp(new Headers({ 'fly-client-ip': '203.0.113.7' }))).toBe('203.0.113.7');
  });

  it('ignores X-Forwarded-For, which any client can send', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '198.51.100.1' }))).toBeNull();
  });

  it('is null with no headers', () => {
    expect(clientIp(undefined)).toBeNull();
  });

  it('rejects a value that is not an IP address', () => {
    expect(clientIp(new Headers({ 'fly-client-ip': 'someone@example.com' }))).toBeNull();
  });

  it('accepts IPv6', () => {
    expect(clientIp(new Headers({ 'fly-client-ip': '2001:db8::1' }))).toBe('2001:db8::1');
  });
});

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
