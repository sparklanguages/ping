import { notFound, redirect } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isNavigation, reportOnce, rootErrorOptions } from './error-reporting';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('reportOnce', () => {
  it('sends the same thrown object once, with the first details', () => {
    const send = vi.fn();
    const report = reportOnce(send);
    const error = new Error('boom');
    report(error, { routeId: '/saved' });
    report(error, { componentStack: 'at SavedPage' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(error, { routeId: '/saved' });
  });

  it('sends two different errors', () => {
    const send = vi.fn();
    const report = reportOnce(send);
    report(new Error('one'), {});
    report(new Error('two'), {});
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('always sends a thrown primitive', () => {
    const send = vi.fn();
    const report = reportOnce(send);
    report('boom', {});
    report('boom', {});
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('isNavigation', () => {
  it('reads notFound() and redirect() as navigation, and an Error as not', () => {
    expect(isNavigation(notFound())).toBe(true);
    expect(isNavigation(redirect({ to: '/' }))).toBe(true);
    expect(isNavigation(new Error('boom'))).toBe(false);
  });
});

describe('rootErrorOptions', () => {
  const info = { componentStack: 'at App' };

  it('reports an uncaught error at once, with its component stack', () => {
    const report = vi.fn();
    const error = new Error('boom');
    rootErrorOptions(report).onUncaughtError?.(error, info);
    expect(report).toHaveBeenCalledWith(error, { componentStack: 'at App' });
  });

  it('reports a caught error after a microtask, so the router reports first', async () => {
    const report = vi.fn();
    const error = new Error('boom');
    rootErrorOptions(report).onCaughtError?.(error, info);
    expect(report).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(report).toHaveBeenCalledWith(error, { componentStack: 'at App' });
  });

  it('never reports a caught notFound() or redirect()', async () => {
    const report = vi.fn();
    const { onCaughtError } = rootErrorOptions(report);
    onCaughtError?.(notFound(), info);
    onCaughtError?.(redirect({ to: '/' }), info);
    await Promise.resolve();
    expect(report).not.toHaveBeenCalled();
  });
});
