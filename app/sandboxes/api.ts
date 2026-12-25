export type Sandbox = { id: string, state: string | null, task_id: string | null }
export type Entry = { name: string, size: number, is_dir: boolean }
export type Result = { exit_code: number, output: string }

const base = 'https://oo.openonion.ai/api/v1/sandboxes'

export function sandboxApi(token: string) {
  async function request(path: string, method = 'GET', body?: string | File) {
    const response = await fetch(base + path, {
      method, body, cache: 'no-store', redirect: 'error',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      },
    })
    if (!response.ok) {
      const { detail } = await response.json().catch(() => ({}))
      if (response.status === 401) throw new Error('Session expired. Reload to sign in again.')
      if (response.status === 503) throw new Error('Sandboxes are unavailable. Contact your administrator.')
      if (response.status === 504) throw new Error('Operation timed out. Refresh before retrying.')
      throw new Error(typeof detail === 'string' ? detail : `Sandbox request failed (${response.status}).`)
    }
    return response
  }

  const filePath = (id: string, path: string) => `/${id}/files?path=${encodeURIComponent(path)}`
  return {
    list: async (): Promise<Sandbox[]> => (await request('')).json(),
    create: async (): Promise<Sandbox> => (await request('', 'POST')).json(),
    stop: (id: string) => request(`/${id}/stop`, 'POST'),
    remove: (id: string) => request(`/${id}`, 'DELETE'),
    run: async (id: string, command: string): Promise<Result> =>
      (await request(`/${id}/exec`, 'POST', JSON.stringify({ command }))).json(),
    entries: async (id: string, path: string): Promise<Entry[]> =>
      (await request(`/${id}/entries?path=${encodeURIComponent(path)}`)).json(),
    upload: (id: string, path: string, file: File) => request(filePath(id, path), 'PUT', file),
    download: async (id: string, path: string) => (await request(filePath(id, path))).blob(),
  }
}
