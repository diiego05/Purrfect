import { expect, it } from 'vitest';
import {
  parseApiJson,
  parseJsonSafe,
  parseRequestResult,
} from '../src/utils/api';

it('accepts a no-content response', async () => {
  expect(await parseJsonSafe(new Response(null, { status: 204 }))).toEqual({});
});
it.each([200, 502])(
  'handles empty and HTML responses with status %i',
  async (status) => {
    for (const body of [' ', '<html>']) {
      await expect(
        parseJsonSafe(new Response(body, { status }), 'Unavailable'),
      ).rejects.toThrow('Unavailable');
    }
  },
);
it('uses the API error message or a safe fallback', async () => {
  for (const message of ['Denied', null]) {
    await expect(
      parseApiJson(Response.json({ message }, { status: 403 }), 'Fallback'),
    ).rejects.toThrow(message || 'Fallback');
  }
  expect(await parseApiJson(Response.json({ ok: true }), 'Fallback')).toEqual({
    ok: true,
  });
});
it('validates success flag in parseRequestResult', async () => {
  expect(
    await parseRequestResult(
      Response.json({ success: true, id: 1 }),
      'Fallback',
    ),
  ).toEqual({ success: true, id: 1 });
  await expect(
    parseRequestResult(
      Response.json({ success: false, message: 'Failed' }),
      'Fallback',
    ),
  ).rejects.toThrow('Failed');
  await expect(
    parseRequestResult(Response.json({ success: false }), 'Fallback'),
  ).rejects.toThrow('Fallback');
});
