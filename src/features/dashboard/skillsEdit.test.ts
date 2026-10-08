import { describe, expect, it } from 'vitest'
import { SKILLS, type SkillId } from '../../music/skills'
import { toggleSkill } from './skillsEdit'

const all = SKILLS.map((skill) => skill.id)

describe('toggleSkill', () => {
  it('unlocks the skill and every prereq, in path order', () => {
    expect(toggleSkill(['open-a-e'], 'd-string-high2', true)).toEqual([
      'open-a-e',
      'a-string-high2',
      'e-string-high2',
      'd-string-high2',
    ] satisfies SkillId[])
  })

  it('locks the skill and every skill that needs it', () => {
    expect(toggleSkill(all, 'e-string-high2', false)).toEqual(['open-a-e', 'a-string-high2'])
  })
})
