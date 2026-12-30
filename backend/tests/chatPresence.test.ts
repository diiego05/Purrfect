import { createServer } from 'node:http';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import { io, type Socket } from 'socket.io-client';
import { expect, it, vi } from 'vitest';
import { initChatSocket } from '../src/socket/chatSocket';
import { User } from '../src/models/User';
import { Conversation } from '../src/models/Conversation';

vi.mock('../src/models/User', () => ({
  User: { findById: vi.fn(), findOne: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/Conversation', () => ({
  Conversation: { findById: vi.fn() },
}));

it('tracks the last socket, reconnects and shared admin availability only for authorized viewers', async () => {
  const [a, b, admin, other, direct, support] = [1, 2, 3, 4, 5, 6].map((n) =>
    String(n).padStart(24, '0'),
  );
  const saved = new Map<string, Date>();
  vi.stubEnv('JWT_SECRET', 'presence-test-only');
  Object.assign(User, {
    findById: async (_id: string) => ({
      _id,
      role: _id === admin ? 'ADMIN' : 'STUDENT',
    }),
    findOne: ({ _id }: { _id: string }) => ({
      select() {
        return this;
      },
      sort() {
        return this;
      },
      lean: async () => ({ lastChatSeenAt: saved.get(_id || admin) }),
    }),
    updateOne: (
      { _id }: { _id: string },
      { $max }: { $max: { lastChatSeenAt: Date } },
    ) => ({
      exec: async () => saved.set(_id, $max.lastChatSeenAt),
    }),
  });
  Object.assign(Conversation, {
    findById: async (id: string) =>
      id === direct
        ? { conversationType: 'DIRECT', participants: [a, b] }
        : { conversationType: 'SUPPORT', supportRequesterId: a },
  });
  const http = createServer();
  const server = initChatSocket(http);
  const clients: Socket[] = [];
  try {
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const address = http.address();
    if (!address || typeof address === 'string') throw Error('missing address');
    const connect = async (id: string) => {
      const socket = io('http://127.0.0.1:' + address.port, {
        auth: { token: jwt.sign({ id }, 'presence-test-only') },
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
      });
      clients.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      return socket;
    };
    const viewer = await connect(a);
    const join = async (conversationId: string) => {
      const event = once(viewer, 'chat:presence:snapshot');
      viewer.emit('chat:conversation:join', { conversationId });
      return (await event)[0];
    };
    const stranger = await connect(other);
    expect(
      await stranger.emitWithAck('chat:conversation:join', {
        conversationId: direct,
      }),
    ).toMatchObject({ success: false });
    expect(await join(direct)).toMatchObject({
      key: b,
      online: false,
      lastSeenAt: null,
    });
    const first = once(viewer, 'chat:presence');
    const tab1 = await connect(b);
    expect((await first)[0]).toMatchObject({ key: b, online: true });
    const tab2 = await connect(b);
    const closed = once(server.sockets.sockets.get(tab1.id!)!, 'disconnect');
    tab1.disconnect();
    await closed;
    expect(saved.has(b)).toBe(false);
    expect(await join(direct)).toMatchObject({ online: true });
    const last = once(viewer, 'chat:presence');
    tab2.disconnect();
    const offline = (await last)[0];
    expect(offline).toMatchObject({
      online: false,
      lastSeenAt: expect.any(String),
    });
    expect(await join(direct)).toEqual(offline);
    const back = once(viewer, 'chat:presence');
    await connect(b);
    expect((await back)[0].online).toBe(true);
    expect(await join(support)).toMatchObject({
      key: 'ADMIN_SUPPORT',
      online: false,
    });
    const available = once(viewer, 'chat:presence');
    await connect(admin);
    expect((await available)[0]).toMatchObject({
      key: 'ADMIN_SUPPORT',
      online: true,
    });
  } finally {
    clients.forEach((c) => c.disconnect());
    await server.close();
    vi.unstubAllEnvs();
  }
}, 15000);
