import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type InputEvent, type ReactNode, type Ref } from 'react'
import { format } from 'date-fns'

type Field = HTMLInputElement | HTMLTextAreaElement

/** What's wrong with a field, in our words instead of the browser's. */
function problemWith(el: Field): string {
  const v = el.validity
  const { type, min, max, step } = el as HTMLInputElement
  const day = (value: string) => format(new Date(`${value}T00:00`), 'd MMM yyyy')
  if (v.badInput) return type === 'date' ? 'Choose a full date.' : 'Enter a number.'
  if (v.valueMissing) return type === 'date' ? 'Choose a date.' : 'Please fill this in.'
  if (v.typeMismatch) return type === 'email' ? 'Enter a full email, like name@example.com.' : 'Enter a full link, starting with https://'
  if (v.rangeUnderflow) return type === 'date' ? `Choose ${day(min)} or later.` : `Enter ${min} or more.`
  if (v.rangeOverflow) return type === 'date' ? `Choose ${day(max)} or earlier.` : `Enter ${max} or less.`
  if (v.stepMismatch) return Number(step || 1) % 1 ? `Use up to ${step.split('.')[1].length} decimal places.` : 'Use a whole number.'
  if (v.tooShort) return `Use at least ${el.minLength} characters.`
  if (v.tooLong) return `Use ${el.maxLength} characters or fewer.`
  return v.customError ? el.validationMessage : 'Please check this.'
}

interface Options<T> {
  value?: unknown
  required?: boolean
  /** A rule the browser doesn't have. Returns what's wrong, or null. */
  check?: (value: string) => string | null
  /** Something the server found wrong with it. */
  problem?: string
  onInvalid?: (e: FormEvent<T>) => void
  onInput?: (e: InputEvent<T>) => void
  'aria-invalid'?: unknown
  'aria-describedby'?: string
}

/**
 * Lets the browser stop a form that isn't filled in properly, but shows why
 * under the field in our own style instead of in the browser's pop-up.
 */
export function useFieldProblem<T extends Field>(props: Options<T>, outer: Ref<T>) {
  const { value, required, check } = props
  const ref = useRef<T>(null)
  const id = useId()
  const [found, setFound] = useState('')
  const problem = found || props.problem
  useImperativeHandle(outer, () => ref.current!)

  useLayoutEffect(() => {
    if (typeof value !== 'string') return
    const blank = required && value !== '' && !value.trim()
    ref.current?.setCustomValidity(blank ? 'Please fill this in.' : (value && check?.(value)) || '')
  }, [value, required, check])
  // Gone as soon as it changes, whoever changed it.
  useEffect(() => setFound(''), [value])

  return {
    field: {
      ref,
      onInvalid: (e: FormEvent<T>) => {
        e.preventDefault()
        const el = e.currentTarget
        setFound(problemWith(el))
        // Without its pop-up the browser no longer takes people to the first one.
        if (el.form?.querySelector('input:invalid, textarea:invalid, select:invalid') === el) {
          el.focus({ preventScroll: true })
          el.scrollIntoView({ block: 'center' })
        }
        props.onInvalid?.(e)
      },
      onInput: (e: InputEvent<T>) => { setFound(''); props.onInput?.(e) },
      'aria-invalid': problem ? true : props['aria-invalid'] as boolean | undefined,
      'aria-describedby': [props['aria-describedby'], problem && id].filter(Boolean).join(' ') || undefined,
    },
    message: (problem ? <p id={id} role="alert" className="mt-1.5 text-[15px] leading-snug text-brand-text">{problem}</p> : null) as ReactNode,
  }
}
