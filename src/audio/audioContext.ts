let context: AudioContext | null = null

/** The one AudioContext the app shares. Browsers start it suspended until a user gesture resumes it. */
export function getAudioContext(): AudioContext {
  context ??= new AudioContext()
  return context
}

/** Call from a click or key handler so the browser allows sound. */
export async function resumeAudio(): Promise<AudioContext> {
  const ctx = getAudioContext()
  if (ctx.state === 'suspended') await ctx.resume()
  return ctx
}
