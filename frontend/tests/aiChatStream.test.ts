import { afterEach, expect, it, vi } from 'vitest';
import { aiChatApi } from '../src/services/aiChatApi';

vi.mock('../src/services/authApi', () => ({ getAccessToken: () => null }));
afterEach(() => {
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
