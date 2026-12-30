import { afterEach, expect, it, vi } from 'vitest';
import { aiChatApi } from '../src/services/aiChatApi';

const mockAuthFetch = vi.fn();
const mockGetAccessToken = vi.fn<() => string | null>(() => null);
vi.mock('../src/services/authApi', () => ({
  authFetch: (...args: unknown[]) => mockAuthFetch(...args),
  getAccessToken: () => mockGetAccessToken(),
}));
afterEach(() => {
  mockAuthFetch.mockReset();
  mockGetAccessToken.mockReset().mockReturnValue(null);
  vi.unstubAllGlobals();
});

it.each(['done', 'error', 'interrupted'])(
  'ends chat once on %s',
  async (end) => {
    const body =
      'data: {"type":"token","token":"Chào"}\n\n' +
      (end === 'interrupted'
        ? ''
        : 'data: ' + JSON.stringify({ type: end }) + '\n\n');
    vi.stubGlobal('fetch', async () => new Response(body));
    const callbacks = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
    await aiChatApi.sendMessageStream('test', callbacks);
    expect(callbacks.onToken).toHaveBeenCalledWith('Chào');
    expect(callbacks.onDone).toHaveBeenCalledTimes(end === 'done' ? 1 : 0);
    expect(callbacks.onError).toHaveBeenCalledTimes(end === 'done' ? 0 : 1);
  },
);

it('sends bearer token and handles HTTP errors, missing stream, invalid chunks, and network failure', async () => {
  mockGetAccessToken.mockReturnValue('tok.en.sig');
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  fetchMock.mockResolvedValueOnce(
    Response.json({ message: 'Quota exceeded' }, { status: 429 }),
  );
  const cb1 = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
  await aiChatApi.sendMessageStream('hi', cb1);
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
    'Bearer tok.en.sig',
  );
  expect(cb1.onError).toHaveBeenCalledWith('Quota exceeded');

  fetchMock.mockResolvedValueOnce(new Response('not json', { status: 500 }));
  const cb2 = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
  await aiChatApi.sendMessageStream('hi', cb2);
  expect(cb2.onError).toHaveBeenCalledWith(
    'Trợ lý AI không phản hồi (HTTP 500). Vui lòng thử lại.',
  );

  fetchMock.mockResolvedValueOnce(Response.json({}, { status: 503 }));
  const cb2b = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
  await aiChatApi.sendMessageStream('hi', cb2b);
  expect(cb2b.onError).toHaveBeenCalledWith(
    'Trợ lý AI không phản hồi (HTTP 503). Vui lòng thử lại.',
  );

  fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));
  const cb3 = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
  await aiChatApi.sendMessageStream('hi', cb3);
  expect(cb3.onError).toHaveBeenCalledWith(
    'Trình duyệt không hỗ trợ luồng dữ liệu stream.',
  );

  fetchMock.mockResolvedValueOnce(
    new Response(
      ': keep-alive\n\ndata: {bad json\n\ndata: {"type":"done","suggestedCourses":[{"id":"c1"}],"quota":{"remaining":4}}\n\n',
    ),
  );
  const cb4 = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
  await aiChatApi.sendMessageStream('hi', cb4);
  expect(cb4.onDone).toHaveBeenCalledWith({
    suggestedCourses: [{ id: 'c1' }],
    quota: { remaining: 4 },
  });

  fetchMock.mockResolvedValueOnce(
    new Response('data: {"type":"error","message":"Stream failed"}\n\n'),
  );
  const cb4b = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
  await aiChatApi.sendMessageStream('hi', cb4b);
  expect(cb4b.onError).toHaveBeenCalledWith('Stream failed');

  fetchMock.mockRejectedValueOnce(new Error('network down'));
  const cb5 = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
  await aiChatApi.sendMessageStream('hi', cb5);
  expect(cb5.onError).toHaveBeenCalledWith(
    'Trợ lý AI đang bận phản hồi. Vui lòng thử lại sau.',
  );
});

it('calls REST endpoints for chat, quota, resetQuota, and suggestions', async () => {
  mockAuthFetch
    .mockResolvedValueOnce(Response.json({ success: true, reply: 'hi' }))
    .mockResolvedValueOnce(
      Response.json({ success: true, data: { remaining: 5 } }),
    )
    .mockResolvedValueOnce(
      Response.json({ success: true, message: 'reset ok' }),
    );
  vi.stubGlobal('fetch', async () =>
    Response.json({ success: true, data: ['Gợi ý 1'] }),
  );

  expect(await aiChatApi.sendMessage('hello')).toEqual({
    success: true,
    reply: 'hi',
  });
  expect(await aiChatApi.getQuota()).toEqual({
    success: true,
    data: { remaining: 5 },
  });
  expect(await aiChatApi.resetQuota()).toEqual({
    success: true,
    message: 'reset ok',
  });
  expect(await aiChatApi.getSuggestions()).toEqual({
    success: true,
    data: ['Gợi ý 1'],
  });
});
