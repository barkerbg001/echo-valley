// Sharing a valley: the link carries the seed (and how far the sharer got), and nothing else.
import { describe, it, expect } from 'vitest'
import { shareLink, shareText, readShared, sharedWelcome } from '../sources/Game/State/shareLogic.js'

describe('the share link', () =>
{
    it('is the same page with only the seed in the address', () =>
    {
        const link = new URL(shareLink('https://example.com/play/?seed=old&debug#x', 'moss-run'))
        expect(link.origin + link.pathname).toBe('https://example.com/play/')
        expect([...link.searchParams.keys()]).toEqual(['seed'])
        expect(link.searchParams.get('seed')).toBe('moss-run')
        expect(link.hash).toBe('')
    })

    it('says how many friends are home once there are any', () =>
    {
        expect(new URL(shareLink('http://localhost/', 'p', 0)).searchParams.has('home')).toBe(false)
        expect(new URL(shareLink('http://localhost/', 'p', 4)).searchParams.get('home')).toBe('4')
    })

    it('survives seeds with spaces and odd characters', () =>
    {
        const seed = 'Bradley’s valley & co'
        const link = shareLink('http://localhost/', `  ${seed}  `)
        expect(new URL(link).searchParams.get('seed')).toBe(seed)
        expect(new URL(shareLink('http://localhost/', 'x'.repeat(60))).searchParams.get('seed')).toHaveLength(40)
    })
})

describe('reading a shared link', () =>
{
    it('reads how far the sharer got', () =>
    {
        expect(readShared('?seed=p&home=4', 17)).toEqual({ home: 4 })
        expect(readShared('?seed=p&home=17', 17)).toEqual({ home: 17 })
    })

    it('ignores links that say nothing, or something impossible', () =>
    {
        for(const search of ['?seed=p', '?home=0', '?home=18', '?home=-2', '?home=3.5', '?home=abc', '?home=1e2', '?home='])
            expect(readShared(search, 17), search).toBe(null)
    })

    it('tells the newcomer about it, and the sharer what they are sending', () =>
    {
        expect(sharedWelcome('p', { home: 4 }, 17)).toContain('4 of 17')
        expect(sharedWelcome('p', { home: 17 }, 17)).toContain('all 17')
        expect(shareText('p', 0, 17)).toContain('same valley')
        expect(shareText('p', 4, 17)).toContain('4 of 17')
        expect(shareText('p', 17, 17, true)).toContain('festival')
    })
})
