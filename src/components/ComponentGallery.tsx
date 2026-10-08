import { useState } from 'react'
import { parsePitch } from '../music/pitch'
import { parseMeasures } from '../music/song'
import { Fingerboard, type FingerMark } from './Fingerboard'
import { NoteFlashcard } from './NoteFlashcard'
import { Staff } from './Staff'
import { TuningMeter } from './TuningMeter'
import './ComponentGallery.css'

const song = {
  key: 'A',
  timeSignature: [4, 4] as const,
  measures: parseMeasures('A4:q r:q C#5:8 D5:8 E5:q | F5:8 F#5:8 G#5:h A5:q'),
}

const verdicts = {
  0: 'correct',
  1: 'out-of-tune',
  2: 'wrong-note',
  3: 'missed',
} as const

const marks: FingerMark[] = [
  { string: 'G', spot: 'open', tone: 'hint' },
  { string: 'D', spot: '1', tone: 'target' },
  { string: 'A', spot: 'low2', tone: 'played' },
  { string: 'A', spot: 'high2', tone: 'good' },
  { string: 'E', spot: '3', tone: 'oops', label: 'oops' },
]

export default function ComponentGallery() {
  const [clicked, setClicked] = useState<string>('none yet')

  return (
    <main className="vl-gallery">
      <h1>Component gallery</h1>
      <p className="gallery-note">Last click: {clicked}</p>

      <section className="card">
        <h2>Staff</h2>
        <Staff
          song={song}
          currentIndex={4}
          verdicts={verdicts}
          showFingerings
          showNoteNames
          onNoteClick={(index) => setClicked(`note ${index}`)}
        />
      </section>

      <section className="card">
        <h2>Staff, narrow lines</h2>
        <div className="narrow">
          <Staff song={song} currentIndex={4} showFingerings />
        </div>
      </section>

      <section className="card">
        <h2>Loop, second measure</h2>
        <Staff song={song} measureRange={[1, 1]} showFingerings />
      </section>

      <section className="card flash-row">
        <h2>Flashcards</h2>
        <div className="row">
          <NoteFlashcard pitch={parsePitch('C#5')} keySignature="A" />
          <NoteFlashcard pitch={parsePitch('A4')} keySignature="A" verdict="correct" />
          <NoteFlashcard pitch={parsePitch('B4')} verdict="wrong" />
          <NoteFlashcard pitch={parsePitch('G3')} />
          <NoteFlashcard pitch={parsePitch('B5')} />
        </div>
      </section>

      <section className="card">
        <h2>Fingerboard</h2>
        <Fingerboard
          marks={marks}
          showNoteNames
          onSpotClick={(placement) => setClicked(`${placement.string} ${placement.spot.label}`)}
        />
      </section>

      <section className="card">
        <h2>Tuning meter</h2>
        <div className="meter-row">
          <TuningMeter cents={-40} tolerance={10} />
          <TuningMeter cents={0} tolerance={10} />
          <TuningMeter cents={15} tolerance={10} />
          <TuningMeter cents={null} tolerance={10} />
        </div>
      </section>
    </main>
  )
}
