import { afterEach, expect, it, vi } from 'vitest';
import { Course } from '../src/models/Course';
import { chat, streamChat } from '../src/services/aiChatService';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('answers coupon instructions locally even when AI services are offline', async () => {
  const network = vi.fn(() => {
    throw new Error('offline');
  });
  vi.stubGlobal('fetch', network);
  const result = await chat('Cach su dung ma giam gia?');
  expect(result.message).toContain('Áp dụng');
  const chunks = [];
  for await (const chunk of streamChat('Cách sử dụng mã giảm giá'))
    chunks.push(chunk);
  expect(chunks).toEqual([
    { type: 'token', token: result.message },
    { type: 'done', suggestedCourses: [] },
  ]);
  expect(network).not.toHaveBeenCalled();
});

it('sends published course details and the effective price to RAG', async () => {
  const find = vi.spyOn(Course, 'find').mockReturnValue({
    select: () => ({
      lean: async () => [
        { _id: '42', title: 'Python', price: 900, discountPrice: 500 },
      ],
    }),
  } as unknown as ReturnType<typeof Course.find>);
  const fetchMock = vi.fn(
    async () => new Response('{"text":"Python"}\n{"done":true}\n'),
  );
  vi.stubGlobal('fetch', fetchMock);
  const stream = streamChat('Python', '42');
  try {
    expect((await stream.next()).value).toEqual({
      type: 'token',
      token: 'Python',
    });
    expect(find).toHaveBeenCalledWith({
      status: 'PUBLISHED',
      isDeleted: false,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      userPrompt: 'Python',
      courseId: '42',
      courses: [{ course_id: '42', title: 'Python', price: 500 }],
    });
  } finally {
    await stream.return(undefined);
  }
});
