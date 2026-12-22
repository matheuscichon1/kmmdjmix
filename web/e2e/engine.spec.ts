import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/e2e/harness.html')
  await page.waitForFunction(() => window.harness)
  await page.mouse.click(10, 10) // browsers only start audio after a gesture
})

test('plays a 44.1 kHz file', async ({ page }) => {
  const state = await page.evaluate(async () => {
    const { client, wav, sleep, state } = window.harness
    await client.load('A', wav({ seconds: 10 }))
    await client.send({ type: 'play', deck: 'A' })
    await sleep(2000)
    return state().A
  })
  expect(state.duration).toBeCloseTo(10, 1)
  expect(state.position).toBeGreaterThan(1.7)
  expect(state.position).toBeLessThan(2.1)
  expect(state.playing).toBe(true)
  expect(state.underruns).toBe(0)
})

test('loading B does not interrupt A', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { client, wav, sleep, state, clockLag } = window.harness
    const long = wav({ seconds: 300 })
    await client.load('A', wav({ seconds: 60 }))
    await client.send({ type: 'tempo', deck: 'A', rate: 1.08 })
    await client.send({ type: 'play', deck: 'A' })
    await sleep(1000)
    const lag = await clockLag(async () => {
      await client.load('B', long)
      await sleep(1000)
    })
    return { lag, a: state().A, b: state().B }
  })
  expect(result.b.duration).toBeCloseTo(300, 1)
  expect(result.a.playing).toBe(true)
  expect(result.a.underruns).toBe(0)
  expect(result.lag).toBeLessThan(0.05)
})

test('rejects a text file', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { client, wav, sleep, state } = window.harness
    await client.load('A', wav({ seconds: 5 }))
    const reason = await client
      .load('A', new File(['not audio'], 'notes.mp3'))
      .catch((error) => error.reason)
    await sleep(200)
    return { reason, duration: state().A.duration }
  })
  expect(result.reason).toBe('unreadable')
  expect(result.duration).toBeCloseTo(5, 1)
})

test('rejects a track over 20 minutes', async ({ page }) => {
  const reason = await page.evaluate(() => {
    const { client, wav } = window.harness
    const file = wav({ seconds: 21 * 60, sampleRate: 8000, channels: 1 })
    return client.load('A', file).catch((error) => error.reason)
  })
  expect(reason).toBe('tooLong')
})

test('the last of two quick loads wins', async ({ page }) => {
  const duration = await page.evaluate(async () => {
    const { client, wav, sleep, state } = window.harness
    await Promise.all([
      client.load('A', wav({ seconds: 120 })),
      client.load('A', wav({ seconds: 3 })),
    ])
    await sleep(200)
    return state().A.duration
  })
  expect(duration).toBeCloseTo(3, 1)
})

test('refused commands say why', async ({ page }) => {
  const answers = await page.evaluate(async () => {
    const { client, wav } = window.harness
    await client.load('A', wav({ seconds: 5 }))
    await client.load('B', wav({ seconds: 5 }))
    const first = await client.send({ type: 'sync', deck: 'B' })
    await client.send({ type: 'grid', deck: 'A', grid: { bpm: 60, firstBeat: 0 } })
    await client.send({ type: 'grid', deck: 'B', grid: { bpm: 170, firstBeat: 0 } })
    const second = await client.send({ type: 'sync', deck: 'B' })
    await client.send({ type: 'grid', deck: 'B', grid: { bpm: 60.6, firstBeat: 0 } })
    return [first, second, await client.send({ type: 'sync', deck: 'B' })]
  })
  expect(answers).toEqual(['noGrid', 'outOfRange', 'ok'])
})
