import { SKILL_BY_ID, SKILLS, type SkillId } from '../../music/skills'

export function toggleSkill(unlocked: readonly SkillId[], id: SkillId, on: boolean): SkillId[] {
  const have = new Set<SkillId>(unlocked)
  if (on) {
    const add = (skillId: SkillId) => {
      for (const pre of SKILL_BY_ID[skillId].prereqs) add(pre)
      have.add(skillId)
    }
    add(id)
  } else {
    const drop = new Set<SkillId>([id])
    let grew = true
    while (grew) {
      grew = false
      for (const skill of SKILLS) {
        if (drop.has(skill.id)) continue
        if (skill.prereqs.some((pre) => drop.has(pre))) {
          drop.add(skill.id)
          grew = true
        }
      }
    }
    for (const skillId of drop) have.delete(skillId)
  }
  return SKILLS.filter((skill) => have.has(skill.id)).map((skill) => skill.id)
}
