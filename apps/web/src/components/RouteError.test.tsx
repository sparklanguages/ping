// @vitest-environment happy-dom
// The one React test that renders: an error boundary only catches in a real React DOM
// render (on the server the router draws its error component without catching). It
// mounts the way main.tsx does, with the same root and router error options.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ErrorDetails, reportOnce, rootErrorOptions } from '#/lib/error-reporting';
import { RouteError, reportRouteErrors } from './RouteError';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // React and the router log every caught error; the test checks the report instead.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

/**
 * Mounts a router at `path`, wired as `createAppRouter` wires it. Its `/broken` route throws
 * while `broken.on` is true, and has a child route, `/broken/child`.
 */
async function mountBrokenRoute(
  send: (error: unknown, details: ErrorDetails) => void,
  path = '/broken',
) {
  const report = reportOnce(send);
  const broken = { on: true };
  const rootRoute = createRootRoute({ component: Outlet });
  const brokenRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/broken',
    component: () => {
      if (broken.on) throw new Error('The Thread list fell over');
      return (
        <>
          <p>Threads</p>
          <Outlet />
        </>
      );
    },
  });
  const childRoute = createRoute({
    getParentRoute: () => brokenRoute,
    path: 'child',
    component: () => <p>Child</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([brokenRoute.addChildren([childRoute])]),
    history: createMemoryHistory({ initialEntries: [path] }),
    defaultErrorComponent: RouteError,
  });
  reportRouteErrors(router, report);
  await act(async () => {
    root = createRoot(container, rootErrorOptions(report));
    root.render(<RouterProvider router={router} />);
  });
  return broken;
}

describe('a route that throws', () => {
  it('shows Ping’s error screen and reports the error once, with its route', async () => {
    const send = vi.fn();
    await mountBrokenRoute(send);

    expect(container.querySelector('h1')?.textContent).toBe('Something went wrong');
    expect(send).toHaveBeenCalledTimes(1);
    const [error, details] = send.mock.calls[0] as [Error, ErrorDetails];
    expect(error.message).toBe('The Thread list fell over');
    expect(details.routeId).toBe('/broken');
    expect(details.componentStack).toEqual(expect.any(String));
  });

  it('tags the route that threw, not the deepest one open', async () => {
    const send = vi.fn();
    await mountBrokenRoute(send, '/broken/child');

    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0] as [Error, ErrorDetails])[1].routeId).toBe('/broken');
  });

  it('draws the route again on Try again', async () => {
    const broken = await mountBrokenRoute(vi.fn());
    broken.on = false;

    const retry = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    );
    await act(async () => retry?.click());

    expect(container.textContent).toContain('Threads');
  });
});
