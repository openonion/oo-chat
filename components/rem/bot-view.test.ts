import { describe, expect, it } from 'vitest'
import { botView } from './rem-view'

// connectonion#3726 D8: a Bot's chat is drawn inside co rem from the same chat items O Chat's own chat page shows.
describe('botView', () => {
  it('keeps the owner and the Bot in order and nothing else', () => {
    const view = botView([
      { type: 'user', content: '明天下午有空吗？' },
      { type: 'thinking' },
      { type: 'tool_call' },
      { type: 'agent', content: '17:00–18:00 有空。' },
      { type: 'agent', content: '  ' },
    ], 'idle')
    expect(view).toEqual({
      messages: [{ role: 'user', text: '明天下午有空吗？' }, { role: 'assistant', text: '17:00–18:00 有空。' }],
      running: false, steps: [],
    })
  })

  it('says the Bot is working while the turn runs', () => {
    expect(botView([{ type: 'user', content: 'hi' }], 'working').running).toBe(true)
  })
})
