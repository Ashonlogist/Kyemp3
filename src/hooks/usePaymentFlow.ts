import { useEffect, useRef, useState } from 'react'

export const APPROVAL_SECONDS = 120
const POLL_SECONDS = 5

/** `unknown` means we stopped hearing back, which is not the same as a refused payment. */
export type PaymentStep = 'select' | 'waiting' | 'success' | 'failed' | 'unknown'

interface Pending {
  reference: string
  kind: 'momo' | 'card'
  /** Paystack's hosted page, when the payment finishes there. */
  url?: string | null
}

type CheckResult = { status: 'success' | 'pending' | 'failed'; message?: string }

/** Follows one payment from "sent" to an answer, checking every five seconds for two minutes. */
export function usePaymentFlow(check: (reference: string) => Promise<CheckResult>) {
  const [step, setStep] = useState<PaymentStep>('select')
  const [pending, setPending] = useState<Pending | null>(null)
  const [seconds, setSeconds] = useState(APPROVAL_SECONDS)
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  function stop() {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
  }

  useEffect(() => stop, [])

  function wait(p: Pending) {
    stop()
    setPending(p)
    setMessage(null)
    setSeconds(APPROVAL_SECONDS)
    setStep('waiting')
    const endsAt = Date.now() + APPROVAL_SECONDS * 1000
    let nextCheck = Date.now() + POLL_SECONDS * 1000
    let checking = false
    const id = setInterval(async () => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
      setSeconds(left)
      if (!checking && (Date.now() >= nextCheck || left === 0)) {
        checking = true
        try {
          const result = await check(p.reference)
          if (timer.current !== id) return
          if (result.status === 'success') { stop(); setStep('success'); return }
          if (result.status === 'failed') { stop(); fail(result.message); return }
        } catch {
          // A dropped connection says nothing about the payment, so keep checking.
        } finally {
          checking = false
          nextCheck = Date.now() + POLL_SECONDS * 1000
        }
        if (left === 0 && timer.current === id) { stop(); setStep('unknown') }
      }
    }, 1000)
    timer.current = id
  }

  function fail(reason?: string | null) {
    stop()
    setMessage(reason || null)
    setStep('failed')
  }

  return {
    step, seconds, pending, message, wait, fail,
    succeed: () => { stop(); setStep('success') },
    reset: () => { stop(); setStep('select') },
    recheck: () => { if (pending) wait(pending) },
  }
}
