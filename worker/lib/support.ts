import type { Env } from '../env.ts'

/** Passes an email to the support address on to everyone who answers it. */
export async function forwardSupport(message: Pick<ForwardableEmailMessage, 'forward' | 'setReject'>, env: Pick<Env, 'SUPPORT_FORWARD_TO'>): Promise<void> {
  const people = (env.SUPPORT_FORWARD_TO ?? '').split(',').map(p => p.trim()).filter(Boolean)
  let sent = 0
  for (const [i, person] of people.entries()) {
    // Somebody who hasn't confirmed their address mustn't stop the others.
    try { await message.forward(person); sent++ } catch (err) { console.error(`Support email not forwarded to person ${i + 1}:`, err) }
  }
  // Tells the sender, instead of losing their message quietly.
  if (sent === 0) message.setReject('This address is not available right now. Please try again later.')
}
