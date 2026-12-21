import assert from 'node:assert/strict'
import test from 'node:test'
export { assert, test }

export function mockHost({ settings = {}, results = {} } = {}) {
  const data = { settings: structuredClone(settings), storage: {}, secrets: {} }
  const answers = new Map(Object.entries(results))
  const listeners = new Set()
  const calls = []
  return {
    calls, refusals: [], listeners,
    data: () => structuredClone(data),
    callsOf: (method) => calls.filter((call) => call.method === method).map((call) => call.params),
    respond: (method, result) => answers.set(method, result),
    has: (method) => answers.has(method) || ['settings.get', 'settings.set', 'statusBar.update', 'agents.list'].includes(method),
    async call(method, params) {
      calls.push({ method, params })
      if (answers.has(method)) {
        const answer = answers.get(method)
        return typeof answer === 'function' ? answer(params) : structuredClone(answer)
      }
      if (method === 'settings.get') return { settings: structuredClone(data.settings) }
      if (method === 'settings.set') {
        data.settings[params.key] = structuredClone(params.value)
        for (const listener of listeners) await listener({ key: params.key })
        return null
      }
      if (method === 'agents.list') return { agents: [] }
      if (method === 'statusBar.update') return null
      throw new Error(`Standalone Host has no result for ${method}`)
    }
  }
}

export async function mountWorker(main, { host = mockHost() } = {}) {
  const requests = new Map()
  const events = new Map()
  const commands = new Map()
  const posts = []
  const settingsListeners = new Set()
  const api = {
    host,
    settings: {
      get: async () => (await host.call('settings.get')).settings,
      set: async (key, value) => host.call('settings.set', { key, value }),
      onDidChange: (listener) => { settingsListeners.add(listener); return { dispose: () => settingsListeners.delete(listener) } }
    },
    panels: {
      handle: (name, handler) => requests.set(name, handler),
      post: (event, payload) => posts.push({ event, payload })
    },
    events: {
      on: (name, handler) => {
        const handlers = events.get(name) || []
        handlers.push(handler)
        events.set(name, handlers)
        return { dispose: () => events.set(name, handlers.filter((h) => h !== handler)) }
      }
    },
    commands: { register: (name, handler) => commands.set(name, handler) }
  }
  const onChange = async (event) => { await Promise.all([...settingsListeners].map((listener) => listener(event))) }
  host.listeners.add(onChange)
  await main.default(api)
  let active = true
  return {
    host, posts, refusals: host.refusals,
    request: async (name, input) => {
      if (!requests.has(name)) throw new Error(`No Worker handler for ${name}`)
      return requests.get(name)(input)
    },
    emit: async (name, payload) => Promise.all((events.get(name) || []).map((handler) => handler(payload))),
    command: async (name, input) => commands.get(name)(input),
    async deactivate() {
      if (!active) return
      active = false
      host.listeners.delete(onChange)
      settingsListeners.clear()
      await main.deactivate?.()
    }
  }
}
