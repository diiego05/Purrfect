import { Course } from '../models/Course';
import { searchTerms } from '../utils/courseSearch';

const url =
  process.env.ELASTICSEARCH_URL ??
  (process.env.NODE_ENV === 'production' ? '' : 'http://127.0.0.1:9200');
const index = process.env.ELASTICSEARCH_INDEX || 'purrfect-courses-v1';
const key = process.env.ELASTICSEARCH_API_KEY;
let ready = false;
let syncing = false;

async function request(path: string, body: object | string, method = 'POST') {
  const bulk = typeof body === 'string';
  const response = await fetch(url + '/' + index + path, {
    method,
    headers: {
      'Content-Type': bulk ? 'application/x-ndjson' : 'application/json',
      ...(key ? { Authorization: 'ApiKey ' + key } : {}),
    },
    body: bulk ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(bulk ? 15000 : 2500),
  });
  const data = await response.json();
  if (
    !response.ok &&
    data.error?.type !== 'resource_already_exists_exception'
  ) {
    throw new Error('Elasticsearch HTTP ' + response.status);
  }
  return data;
}

export async function syncCourseIndex() {
  if (!url || syncing) return;
  syncing = true;
  try {
    if (!ready) {
      const field = { type: 'text', fields: { raw: { type: 'wildcard' } } };
      await request(
        '',
        {
          mappings: { properties: { title: field, description: field } },
        },
        'PUT',
      );
    }
    const existing = await request('/_search', {
      size: 10000,
      track_total_hits: true,
      query: { match_all: {} },
    });
    if (existing.hits.total.value > 10000) throw new Error('Index too large');
    const previous = new Map<string, { title: string; description: string }>();
    for (const hit of existing.hits.hits) previous.set(hit._id, hit._source);
    const courses = await Course.find({ status: 'PUBLISHED', isDeleted: false })
      .select('title shortDescription')
      .lean();
    const lines: string[] = [];
    for (const course of courses) {
      const _id = String(course._id);
      const title = searchTerms(course.title).plain;
      const description = searchTerms(course.shortDescription || '').plain;
      const old = previous.get(_id);
      previous.delete(_id);
      if (old?.title === title && old.description === description) continue;
      lines.push(
        JSON.stringify({ index: { _id } }),
        JSON.stringify({ title, description }),
      );
    }
    for (const _id of previous.keys())
      lines.push(JSON.stringify({ delete: { _id } }));
    if (lines.length) {
      const result = await request(
        '/_bulk?refresh=wait_for',
        lines.join('\n') + '\n',
      );
      if (result.errors) throw new Error('Bulk indexing failed');
    }
    ready = true;
  } catch {
    ready = false;
    console.warn('[Search] Elasticsearch sync unavailable, using MongoDB');
  } finally {
    syncing = false;
  }
}

export async function searchCourseIds(query: string): Promise<string[] | null> {
  if (!ready) return null;
  const { plain, telex } = searchTerms(query);
  if (!plain) return [];
  const should = [...new Set([plain, telex])].flatMap((term) => {
    const value = '*' + term.replace(/[\\*?]/g, '\\$&') + '*';
    return [
      { wildcard: { 'title.raw': { value, boost: 5 } } },
      { wildcard: { 'description.raw': { value } } },
      ...(term.length >= 4 && /^[a-z0-9 ]+$/.test(term)
        ? [
            {
              multi_match: {
                query: term,
                fields: ['title^3', 'description'],
                operator: 'and',
                fuzziness: 1,
              },
            },
          ]
        : []),
    ];
  });
  try {
    const data = await request('/_search', {
      size: 10000,
      _source: false,
      track_total_hits: true,
      query: { bool: { should } },
    });
    if (data.timed_out || data._shards.failed || data.hits.total.value > 10000)
      return null;
    return data.hits.hits.map((hit: { _id: string }) => hit._id);
  } catch {
    ready = false;
    return null;
  }
}
