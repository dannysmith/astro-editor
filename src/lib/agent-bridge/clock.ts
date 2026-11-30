/**
 * Moves the page's clock, for screenshots that should come out the same
 * whenever they're retaken: relative times ("5 days ago") and today's date
 * then read the same. The clock keeps ticking from the new time, so timeouts
 * and anything measuring how long something took still work.
 */
const RealDate = Date
let current: string | null = null

/**
 * Sets the page's clock to `iso` (local time, like `2026-11-28T10:00:00`), or
 * back to the real time with null. Setting the time it was already set to
 * leaves the clock running, so time never goes backwards between shots.
 * Returns whether the clock moved.
 */
export function setClock(iso: string | null): boolean {
  if (iso === current) return false
  current = iso
  globalThis.Date =
    iso === null
      ? RealDate
      : shiftedDate(new RealDate(iso).getTime() - RealDate.now())
  return true
}

/** `Date`, running `offset` milliseconds from the real time */
function shiftedDate(offset: number): DateConstructor {
  class ShiftedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(RealDate.now() + offset)
      else super(...(args as [string]))
    }

    static override now() {
      return RealDate.now() + offset
    }

    // Dates made before the clock moved are still dates
    static override [Symbol.hasInstance](value: unknown) {
      return value instanceof RealDate
    }
  }
  // Calling it without `new` isn't supported, which DateConstructor allows
  return ShiftedDate as unknown as DateConstructor
}
