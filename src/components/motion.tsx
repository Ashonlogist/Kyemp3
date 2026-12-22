import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

const SELECTED = ':scope > [aria-current="page"], :scope > [aria-pressed="true"], :scope > [data-state="active"]'

/**
 * The dark highlight behind the selected tab. It slides to whichever sibling is
 * selected. The parent must be `relative`, and so must each tab.
 */
export function SlidingPill() {
  const ref = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const pill = ref.current!
    const strip = pill.parentElement!
    function place() {
      const tab = strip.querySelector<HTMLElement>(SELECTED)
      if (!tab?.offsetWidth) { pill.style.opacity = '0'; return }
      // Appear in place the first time, then slide.
      const jump = pill.style.opacity !== '1'
      if (jump) pill.style.transition = 'none'
      pill.style.opacity = '1'
      pill.style.width = `${tab.offsetWidth}px`
      pill.style.height = `${tab.offsetHeight}px`
      pill.style.transform = `translate(${tab.offsetLeft}px, ${tab.offsetTop}px)`
      if (jump) { void pill.offsetWidth; pill.style.transition = '' }
    }
    place()
    const sizes = new ResizeObserver(place)
    const watchSizes = () => { sizes.disconnect(); sizes.observe(strip); for (const el of strip.children) if (el !== pill) sizes.observe(el) }
    watchSizes()
    const changes = new MutationObserver(list => { if (list.some(m => m.type === 'childList')) watchSizes(); place() })
    changes.observe(strip, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current', 'aria-pressed', 'data-state'] })
    return () => { sizes.disconnect(); changes.disconnect() }
  }, [])

  return <span ref={ref} aria-hidden="true" className="sliding-pill" style={{ opacity: 0 }} />
}

const LEAVE_MS = 180

/** Keeps a menu or sheet on screen just long enough to animate away. */
export function Presence({ show, children }: { show: boolean; children: ReactNode }) {
  const [here, setHere] = useState(show)
  const last = useRef(children)
  if (show) last.current = children

  useEffect(() => {
    if (show) { setHere(true); return }
    const timer = setTimeout(() => setHere(false), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [show])

  if (!show && !here) return null
  return <div className="contents" data-leaving={show ? undefined : ''} inert={!show}>{last.current}</div>
}
