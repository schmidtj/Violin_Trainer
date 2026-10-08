export const PARENT_SESSION_KEY = 'violin-parent-unlocked'

export function parentSessionOpen(): boolean {
  return sessionStorage.getItem(PARENT_SESSION_KEY) === '1'
}

export function markParentSession(): void {
  sessionStorage.setItem(PARENT_SESSION_KEY, '1')
}

export function clearParentSession(): void {
  sessionStorage.removeItem(PARENT_SESSION_KEY)
}

/** Two-digit multiplication: easy for a grown-up, out of reach for a 7-year-old. */
export const RESET_QUESTION = 'What is 12 × 13?'

export function resetAnswerOk(answer: string): boolean {
  return Number(answer.trim()) === 156
}

export type PinFlow =
  | { kind: 'create'; digits: string; first: string | null; error: string }
  | { kind: 'enter'; digits: string; error: string }
  | { kind: 'reset'; answer: string; error: string }

export type PinEvent =
  | { type: 'digit'; digit: string }
  | { type: 'delete' }
  | { type: 'forgot' }
  | { type: 'back' }
  | { type: 'answer'; value: string }
  | { type: 'submit-reset' }
  | { type: 'reject' }

export type PinEffect =
  | { type: 'none' }
  | { type: 'save-pin'; pin: string }
  | { type: 'clear-pin' }
  | { type: 'try-pin'; pin: string }

export function initialPinFlow(parentPin: string): PinFlow {
  if (parentPin === '') return { kind: 'create', digits: '', first: null, error: '' }
  return { kind: 'enter', digits: '', error: '' }
}

function appendDigit(digits: string, digit: string): string {
  if (!/^\d$/.test(digit) || digits.length >= 4) return digits
  return digits + digit
}

export function pinStep(flow: PinFlow, event: PinEvent): { flow: PinFlow; effect: PinEffect } {
  const stay = { flow, effect: { type: 'none' } as const }

  switch (event.type) {
    case 'forgot':
      if (flow.kind !== 'enter') return stay
      return { flow: { kind: 'reset', answer: '', error: '' }, effect: { type: 'none' } }
    case 'back':
      if (flow.kind !== 'reset') return stay
      return { flow: { kind: 'enter', digits: '', error: '' }, effect: { type: 'none' } }
    case 'answer':
      if (flow.kind !== 'reset') return stay
      return { flow: { ...flow, answer: event.value, error: '' }, effect: { type: 'none' } }
    case 'submit-reset':
      if (flow.kind !== 'reset') return stay
      if (!resetAnswerOk(flow.answer)) {
        return { flow: { ...flow, error: "That isn't the answer." }, effect: { type: 'none' } }
      }
      return { flow: { kind: 'create', digits: '', first: null, error: '' }, effect: { type: 'clear-pin' } }
    case 'reject':
      if (flow.kind !== 'enter') return stay
      return { flow: { kind: 'enter', digits: '', error: "That PIN doesn't match." }, effect: { type: 'none' } }
    case 'delete':
      if (flow.kind === 'reset') return stay
      return { flow: { ...flow, digits: flow.digits.slice(0, -1), error: '' }, effect: { type: 'none' } }
    case 'digit': {
      if (flow.kind === 'reset') return stay
      const digits = appendDigit(flow.digits, event.digit)
      if (digits === flow.digits) return stay
      if (digits.length < 4) return { flow: { ...flow, digits, error: '' }, effect: { type: 'none' } }
      if (flow.kind === 'enter') {
        return { flow: { kind: 'enter', digits, error: '' }, effect: { type: 'try-pin', pin: digits } }
      }
      if (flow.first === null) {
        return { flow: { kind: 'create', digits: '', first: digits, error: '' }, effect: { type: 'none' } }
      }
      if (flow.first !== digits) {
        return {
          flow: { kind: 'create', digits: '', first: null, error: "Those PINs don't match. Try again." },
          effect: { type: 'none' },
        }
      }
      return { flow: { kind: 'create', digits, first: digits, error: '' }, effect: { type: 'save-pin', pin: digits } }
    }
    default: {
      const leftover: never = event
      return leftover
    }
  }
}
