import { describe, expect, it } from 'vitest'
import { midi } from '../../music/pitch'
import { intonationSentence, missedNoteLabel, whatToWorkOnNext } from './advice'

describe('what to work on next', () => {
  it('names the sharp finger, the missed note, and the tricky measure', () => {
    expect(
      whatToWorkOnNext({
        intonation: [{ string: 'A', spot: 'high2', avgCents: 18, count: 6 }],
        missed: [{ midi: midi(71), wrong: 4, missed: 1 }],
        trouble: [{ songTitle: 'Twinkle, Twinkle, Little Star', measure: 2 }],
        slipping: [{ title: 'Lightly Row' }],
        nextSkillTitle: 'D string',
      }),
    ).toEqual([
      '2nd finger on the A string tends to be 18 cents sharp: high 2 too high.',
      'B (1 on the A string) came up 5 times. Practice that note on its own.',
      'Measure 3 of Twinkle, Twinkle, Little Star is the tricky spot. Loop it slowly.',
    ])
  })

  it('skips a drift with too few samples and keeps the slipping song', () => {
    expect(
      whatToWorkOnNext({
        intonation: [{ string: 'A', spot: 'high2', avgCents: 18, count: 2 }],
        missed: [],
        trouble: [],
        slipping: [{ title: 'Lightly Row' }],
        nextSkillTitle: 'D string',
      }),
    ).toEqual([
      'Lightly Row has been less accurate lately. Take it slower.',
      'Next skill to unlock: D string.',
    ])
  })

  it('skips a drift under 8 cents', () => {
    expect(
      whatToWorkOnNext({
        intonation: [{ string: 'E', spot: '1', avgCents: 4, count: 10 }],
        missed: [],
        trouble: [],
        slipping: [],
        nextSkillTitle: null,
      }),
    ).toEqual([])
  })

  it('spells a taught flat and says where the finger goes', () => {
    expect(missedNoteLabel({ midi: midi(58), wrong: 1, missed: 0 })).toEqual({
      name: 'B♭',
      where: 'Low 2 on the G string',
      placement: { string: 'G', spot: 'low2' },
    })
    expect(intonationSentence({ string: 'A', spot: 'high2', avgCents: 18, count: 4 })).toBe(
      '2nd finger on the A string tends to be 18 cents sharp: high 2 too high',
    )
  })
})
