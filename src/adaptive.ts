import { Util } from 'konva/lib/Util'

// Limit only batched canvas paints. Input, autosave and workers remain independent.
export function installFramePolicy() {
  let last = -Infinity, activeUntil = performance.now() + 650
  let frame = 0, timer = 0, searching = false, minimized = false
  let pending: Array<() => void> = []
  const root = document.documentElement
  const hidden = () => minimized || document.hidden
  const interval = () => searching ? 200 : performance.now() < activeUntil ? 1000 / 60 : 100
  function paint(now: number) {
    frame = 0
    if (hidden()) return
    const period = interval()
    if (now - last < period - 0.6) { schedule(); return }
    last = now - last > period * 2 ? now : last + period
    const batch = pending
    pending = []
    for (const cb of batch) cb()
  }
  function schedule() {
    if (hidden() || !pending.length || frame || timer) return
    const wait = last + interval() - performance.now() - 16
    if (wait > 2) {
      timer = window.setTimeout(() => {timer = 0; schedule()}, wait)
    } else frame = requestAnimationFrame(paint)
  }
  function reset() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    timer = frame = 0
    root.toggleAttribute('data-paused', hidden())
    schedule()
  }
  Util.requestAnimFrame = callback => {
    pending.push(() => callback())
    schedule()
  }
  function wake() {
    const wasIdle = performance.now() >= activeUntil
    activeUntil = performance.now() + 650
    if (wasIdle && !searching) reset()
  }
  for (const event of ['pointermove','pointerdown','pointerup','wheel','keydown','resize','focus']) {
    window.addEventListener(event, wake, {capture:true, passive:true})
  }
  window.addEventListener('desktop-scan', () => {
    searching = root.hasAttribute('data-scanning')
    reset()
  })
  window.addEventListener('desktop-minimize', () => { minimized = true; reset() })
  window.addEventListener('desktop-restore', () => { minimized = false; wake(); reset() })
  document.addEventListener('visibilitychange', reset)
}
