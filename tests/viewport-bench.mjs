// Run in the production page after pointer-down at the centre of the canvas.
// Count actual redraws on the overlay, not idle animation frame callbacks.
export function viewportBench() {
  window.viewportReport = null
  measure().then(
    (result) => {
      window.viewportReport = result
    },
    (error) => {
      window.viewportReport = { error: String(error) }
    },
  )
  async function measure() {
    const canvas = document.querySelector('canvas[aria-label="三维宇宙视图"]')
    const ctx = canvas.getContext('2d')
    let frames = 0
    const clear = ctx.clearRect
    ctx.clearRect = function (...args) {
      frames++
      return clear.apply(this, args)
    }
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    function days() {
      const [, d, h, m, s] = document
        .querySelector('.readout strong')
        .textContent.match(/第 ([\d,]+) 天\s+(\d+):(\d+):(\d+)/)
      return +d.replaceAll(',', '') + (+h * 3600 + +m * 60 + +s) / 86400
    }
    try {
      const warm = performance.now()
      while (performance.now() - warm < 10000) await frame()
      const start = performance.now(),
        initial = days()
      let last = start,
        worst = 0,
        cycles = 0
      frames = 0
      while (performance.now() - start < 60000) {
        await frame()
        const t = performance.now(),
          angle = (t - start) / 1400
        worst = Math.max(t - last, worst)
        last = t
        canvas.dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: 1,
            buttons: 1,
            clientX: innerWidth / 2 + 220 * Math.sin(angle),
            clientY: innerHeight / 2 + 60 * Math.sin(angle * 1.3),
          }),
        )
        if (cycles++ % 4 === 0)
          canvas.dispatchEvent(
            new WheelEvent('wheel', { deltaY: 8 * Math.sin(angle * 2), cancelable: true }),
          )
      }
      const elapsed = (performance.now() - start) / 1000,
        advanced = days() - initial
      const pause = performance.now()
      document.querySelector('button[aria-label="暂停"]').click()
      while (!document.querySelector('button[aria-label="播放"]') && performance.now() - pause < 3000)
        await frame()
      await frame()
      return {
        width: innerWidth,
        height: innerHeight,
        dpr: devicePixelRatio,
        elapsed,
        frames,
        cycles,
        fps: frames / elapsed,
        advanced,
        worst,
        pauseMs: performance.now() - pause,
      }
    } finally {
      ctx.clearRect = clear
    }
  }
}
