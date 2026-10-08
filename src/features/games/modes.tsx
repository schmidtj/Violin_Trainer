import type { ReactNode } from 'react'
import type { FingerMark } from '../../components/Fingerboard'
import type { SkillId } from '../../music/skills'
import type { Placement } from '../../music/violin'
import { FindView, NameView, PlayView } from './views'
import {
  findMarks,
  judgeFind,
  judgeName,
  judgePlay,
  nameMarks,
  playMarks,
  type NamePick,
  type PlayPick,
  type Question,
  type Verdict,
} from './round'

export interface ViewProps<P> {
  question: Question
  index: number
  accepting: boolean
  verdict: Verdict | null
  unlocked: readonly SkillId[]
  tolerance: number
  marks: FingerMark[]
  onPick: (pick: P) => void
}

export interface GameModule<P> {
  mode: 'name' | 'find' | 'play'
  title: string
  blurb: string
  prompt: string
  judge: (question: Question, pick: P) => boolean
  marks: (question: Question, pick: P | null, verdict: Verdict | null) => FingerMark[]
  View: (props: ViewProps<P>) => ReactNode
}

export const GAMES = {
  name: {
    mode: 'name',
    title: 'Name that note',
    blurb: 'See a note. Tap its letter.',
    prompt: 'What letter is this?',
    judge: judgeName,
    marks: nameMarks,
    View: NameView,
  },
  find: {
    mode: 'find',
    title: 'Where does it live?',
    blurb: 'See a note. Tap its spot on the fingerboard.',
    prompt: 'Tap where it lives.',
    judge: judgeFind,
    marks: findMarks,
    View: FindView,
  },
  play: {
    mode: 'play',
    title: 'Play it!',
    blurb: 'See a note. Play it on your violin.',
    prompt: 'Play this note.',
    judge: judgePlay,
    marks: playMarks,
    View: PlayView,
  },
} satisfies {
  name: GameModule<NamePick>
  find: GameModule<Placement>
  play: GameModule<PlayPick>
}
