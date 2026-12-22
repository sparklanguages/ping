// THROWAWAY (#243): answers every /api call from fake data, so the design round needs no
// server, database or sign-in. Imported first in main.tsx. Never merged.
import {
  CHANNELS,
  markRead,
  pingRows,
  responsesTo,
  rowsIn,
  sharedRows,
  threadView,
  VIEWER,
} from './fake-data';

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function answer(url: URL): Response {
  const path = url.pathname;
  const now = new Date().toISOString();
  if (path === '/healthz') return json({ ok: true, status: 'ok' });
  if (path === '/api/auth/get-session') {
    return json({
      session: { id: 's', userId: VIEWER.staffId, expiresAt: '2099-01-01T00:00:00.000Z' },
      user: {
        id: VIEWER.staffId,
        name: VIEWER.name,
        email: 'pablo.serra@example.com',
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    });
  }
  if (path === '/api/staff/me') return json({ id: VIEWER.staffId, role: 'member' });
  if (path === '/api/sections') return json([]);
  if (path === '/api/channels') return json(CHANNELS.filter((c) => c.isMember));
  if (path === '/api/channels/browse') return json(CHANNELS);
  if (path === '/api/pings/summary') {
    const rows = pingRows();
    return json({ threadCount: rows.length, channels: [] });
  }
  if (path === '/api/pings') return json({ threads: pingRows(), nextCursor: null });
  if (path === '/api/saved/summary') return json({ count: 1 });
  if (path === '/api/saved') {
    return json({ threads: sharedRows().filter((r) => r.isSaved), nextCursor: null });
  }
  const [, channelId = '', rest = ''] = /^\/api\/channels\/([^/]+)\/?(.*)$/.exec(path) ?? [];
  const channel = CHANNELS.find((c) => c.id === channelId);
  if (channel) {
    if (rest === '') return json(channel);
    if (rest === 'join' || rest === 'leave') {
      channel.isMember = rest === 'join';
      channel.memberCount += channel.isMember ? 1 : -1;
      return json(channel);
    }
    if (rest === 'members') {
      return json({
        members: [],
        actorStaffId: VIEWER.staffId,
        can: { add: false, remove: false, setChannelAdmin: false },
      });
    }
    if (rest === 'mention-candidates') return json({ candidates: [] });
    if (rest === 'threads') {
      const status = url.searchParams.get('status') ?? 'open';
      const rows = rowsIn(channelId);
      const shown = rows.filter((r) => status === 'all' || !!r.resolvedAt === (status !== 'open'));
      return json({
        threads: shown,
        nextCursor: null,
        resolvedHidden: status === 'open' ? rows.length - shown.length : 0,
      });
    }
    const [, threadId = '', sub = ''] = /^threads\/([^/]+)\/?(.*)$/.exec(rest) ?? [];
    if (sub === 'responses') return json({ responses: responsesTo(threadId) });
    if (sub === 'ping') {
      markRead(threadId);
      return json(null, 204);
    }
    const thread = threadView(threadId);
    if (thread) return json(thread);
  }
  return json({ error: { code: 'not_found', message: 'Not in the design round.' } }, 404);
}

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, window.location.href);
  const ours = url.origin === window.location.origin;
  if (!ours || !(url.pathname.startsWith('/api/') || url.pathname === '/healthz')) {
    return realFetch(input, init);
  }
  return answer(url);
};

// The live-updates stream (/api/live) stays silent; the design tool's own stream is left alone.
const RealEventSource = window.EventSource;
window.EventSource = new Proxy(RealEventSource, {
  construct(target, args: [string | URL, EventSourceInit?]) {
    if (String(args[0]) !== '/api/live') return new target(...args);
    return Object.assign(new EventTarget(), { close() {}, readyState: 1 });
  },
});
