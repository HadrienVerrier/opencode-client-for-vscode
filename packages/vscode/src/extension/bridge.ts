import type { Bridge, Surface } from "./assets-server"
import type { BridgeEvent } from "../shared/protocol"

/** Events kept for a plugin that polls late; older ones are replaced by the snapshot. */
const KEEP = 64

type Waiter = { after: number; done: (result: { seq: number; events: unknown[] }) => void }

/**
 * The extension's side of the plugin bridge: one ordered queue per GUI surface, read by long-poll. A poll
 * from before the oldest kept event (a reload, a first poll) starts with `snapshot()`, the state a new GUI
 * needs, so nothing the editor shared before the GUI booted is lost.
 */
export function createBridge(input: {
  snapshot: (surface: Surface) => BridgeEvent[]
  post: (surface: Surface, name: string, body: unknown) => Promise<unknown>
}): Bridge & {
  push(surface: Surface, event: BridgeEvent): void
  /** Surfaces that polled recently: a GUI is running there. */
  live(surface: Surface): boolean
} {
  // Starts at 1: `after=0` means a GUI that never polled, so it must never be an answer's sequence.
  let seq = 1
  const queues = new Map<Surface, { seq: number; event: BridgeEvent }[]>()
  const waiters = new Map<Surface, Set<Waiter>>()
  const seen = new Map<Surface, number>()

  const take = (surface: Surface, after: number) => {
    const queue = queues.get(surface) ?? []
    const fresh = after === 0 || (queue.length > 0 && after < queue[0]!.seq - 1) || after > seq
    // A fresh GUI gets the current state only: replaying old attachments would stack cards it never asked for.
    if (fresh) return { seq, events: input.snapshot(surface) }
    return { seq, events: queue.filter((item) => item.seq > after).map((item) => item.event) }
  }

  return {
    push(surface, event) {
      seq += 1
      const queue = queues.get(surface) ?? []
      queue.push({ seq, event })
      if (queue.length > KEEP) queue.splice(0, queue.length - KEEP)
      queues.set(surface, queue)
      for (const waiter of waiters.get(surface) ?? []) waiter.done(take(surface, waiter.after))
      waiters.get(surface)?.clear()
    },
    live(surface) {
      return (waiters.get(surface)?.size ?? 0) > 0 || Date.now() - (seen.get(surface) ?? 0) < 35_000
    },
    poll(surface, after, wait) {
      seen.set(surface, Date.now())
      const now = take(surface, after)
      if (now.events.length || wait <= 0) return Promise.resolve(now)
      return new Promise((resolve) => {
        const set = waiters.get(surface) ?? new Set<Waiter>()
        waiters.set(surface, set)
        const waiter: Waiter = {
          after,
          done: (result) => {
            clearTimeout(timer)
            seen.set(surface, Date.now())
            resolve(result)
          },
        }
        const timer = setTimeout(() => {
          set.delete(waiter)
          resolve({ seq, events: [] })
        }, wait)
        set.add(waiter)
      })
    },
    post: input.post,
  }
}
