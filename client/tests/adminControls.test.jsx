import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { AdminControls } from '../src/components/AdminControls.jsx'
import { useMatchStore } from '../src/stores/matchStore.js'

vi.mock('../src/stores/matchStore.js', async (importOriginal) => {
  const { useMatchStore: store } = await importOriginal()
  return { useMatchStore: Object.assign((selector) => selector(store.getState()), store) }
})

const initialState = useMatchStore.getState()
afterEach(() => useMatchStore.setState(initialState))

it.each([
  [false, false, 'Pause simulator', false, true],
  [true, false, 'Resume simulator', false, false],
  [true, true, 'Resume simulator', true, true],
])('renders controls from paused=%s and controlPending=%s', (paused, controlPending, toggle, toggleDisabled, deliveryDisabled) => {
  useMatchStore.setState({
    currentMatch: { matchId: 'demo', cycle: 1, lastSeq: 1 },
    simulatorStatus: { enabled: true, manualControlsEnabled: true, running: !paused, paused, controlPending },
  })
  const html = renderToStaticMarkup(<AdminControls user={{ role: 'admin', email: 'admin@example.test' }} />)
  const buttons = [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/g)]
  expect(buttons.map((button) => button[2])).toEqual([
    expect.stringContaining(toggle),
    expect.stringContaining('Simulate one delivery'),
  ])
  expect(buttons.map((button) => button[1].includes('disabled=""'))).toEqual([toggleDisabled, deliveryDisabled])
})
