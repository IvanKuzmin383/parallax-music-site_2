import test from "node:test"
import assert from "node:assert/strict"
import { trackGoalOnce } from "./analytics"

test("deduplicate only accepted goals, never send the local key", () => {
  const env = process.env.NEXT_PUBLIC_YANDEX_METRIKA_ID
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
  const seen = new Map<string, string>()
  const calls: unknown[][] = []
  const browser = {
    sessionStorage: { getItem: seen.get.bind(seen), setItem: seen.set.bind(seen) },
    ym: undefined as ((...args: unknown[]) => void) | undefined,
  }
  try {
    Object.defineProperty(globalThis, "window", { value: browser, configurable: true })
    process.env.NEXT_PUBLIC_YANDEX_METRIKA_ID = "123"
    const goal = () => trackGoalOnce("local-id", "purchase_success", { plan: "start", method: "contains spaces" })
    goal()
    browser.ym = () => { throw new Error("blocked") }
    goal()
    assert.equal(seen.size, 0)
    browser.ym = (...args) => { calls.push(args) }
    goal()
    goal()
    assert.deepEqual(calls, [[123, "reachGoal", "purchase_success", { plan: "start" }]])
    assert.equal(seen.size, 1)
  } finally {
    if (env === undefined) delete process.env.NEXT_PUBLIC_YANDEX_METRIKA_ID
    else process.env.NEXT_PUBLIC_YANDEX_METRIKA_ID = env
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow)
    else Reflect.deleteProperty(globalThis, "window")
  }
})
