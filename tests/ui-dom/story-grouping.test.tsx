import { describe, it, expect, vi } from 'vitest';
vi.mock('@/src/firebase', () => ({ db: {}, storage: {}, auth: {} }));
vi.mock('firebase/firestore');
import { groupStoriesByAuthor } from '@/src/components/feed/StoryCarousel';

const st = (id: string, authorId: string, sec: number) =>
  ({ id, authorId, authorName: authorId, authorUsername: authorId, mediaType: 'text', visibility: 'public', viewsCount: 0, createdAt: { seconds: sec } }) as any;

describe('story grouping', () => {
  it('makes one group per author, oldest story first, own group first, groups contiguous', () => {
    const { groups, flat } = groupStoriesByAuthor(
      [st('a3', 'ann', 300), st('b1', 'bob', 400), st('a1', 'ann', 100), st('m1', 'me', 50), st('a2', 'ann', 200)],
      'me'
    );
    expect(groups.map((g) => g.authorId)).toEqual(['me', 'bob', 'ann']);
    expect(groups.find((g) => g.authorId === 'ann')!.stories.map((s) => s.id)).toEqual(['a1', 'a2', 'a3']);
    expect(flat.map((s) => s.id)).toEqual(['m1', 'b1', 'a1', 'a2', 'a3']);
  });
});
