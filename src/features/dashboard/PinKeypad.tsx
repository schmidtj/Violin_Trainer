interface PinKeypadProps {
  digits: string
  onDigit: (digit: string) => void
  onDelete: () => void
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

export function PinKeypad({ digits, onDigit, onDelete }: PinKeypadProps) {
  return (
    <div className="pin-pad-wrap">
      <div className="pin-dots" aria-label={`${digits.length} of 4 digits`}>
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className={index < digits.length ? 'on' : undefined} />
        ))}
      </div>
      <div className="pin-pad">
        {DIGITS.map((digit) => (
          <button key={digit} type="button" onClick={() => onDigit(digit)}>
            {digit}
          </button>
        ))}
        <span />
        <button type="button" onClick={() => onDigit('0')}>
          0
        </button>
        <button type="button" aria-label="Delete digit" onClick={onDelete}>
          ⌫
        </button>
      </div>
    </div>
  )
}
