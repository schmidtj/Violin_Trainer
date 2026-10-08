import { SKILL_BY_ID, type SkillId } from '../../music/skills'
import './Celebration.css'

/** Full-screen overlay shown when a new skill unlocks. Render it with the id `checkAndApplyUnlocks` returned. */
export function Celebration({ skillId, onClose }: { skillId: SkillId; onClose: () => void }) {
  const skill = SKILL_BY_ID[skillId]
  return (
    <div className="celebration" role="dialog" aria-label="New skill unlocked">
      <div className="celebration-card">
        <div className="celebration-stars" aria-hidden>
          ⭐🌟⭐
        </div>
        <h2>You unlocked a new level!</h2>
        <p className="celebration-skill">{skill.title}</p>
        <p>{skill.description}</p>
        <button onClick={onClose}>Yay!</button>
      </div>
    </div>
  )
}
