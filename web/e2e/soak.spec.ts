import { expect, test } from '@playwright/test'

const MINUTES = 10

test('two key-locked decks run for 10 minutes @soak', async ({ page }) => {
  test.setTimeout((MINUTES + 2) * 60_000)
  await page.goto('/e2e/harness.html')
  await page.waitForFunction(() => window.harness)
  await page.mouse.click(10, 10)
  const result = await page.evaluate(async (minutes) => {
    const { client, wav, sleep, state, clockLag } = window.harness
    // 1.08 consumes track faster than real time, so leave room.
    const file = wav({ seconds: minutes * 60 * 1.08 + 20, bpm: 124 })
    for (const [deck, rate] of [['A', 0.92], ['B', 1.08]] as const) {
      await client.load(deck, file)
      await client.send({ type: 'tempo', deck, rate })
      await client.send({ type: 'play', deck })
    }
    await sleep(1000)
    const start = state()
    const failures = client.audioFailures()
    const lag = await clockLag(() => sleep(minutes * 60_000))
    const end = state()
    return { lag, failures: client.audioFailures() - failures, start, end }
  }, MINUTES)
  console.log(JSON.stringify(result))
  expect(result.end.A.playing && result.end.B.playing).toBe(true)
  expect(result.end.A.underruns).toBe(0)
  expect(result.end.B.underruns).toBe(0)
  expect(result.lag).toBeLessThan(0.05)
})
