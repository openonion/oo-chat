import { useEffect, useMemo, useState } from 'react'
import { HiOutlineDocument, HiOutlineFolder, HiOutlineRefresh, HiOutlineDownload } from 'react-icons/hi'
import { ChatLayout } from '@/components/chat-layout'
import { useIdentity } from '@/hooks/use-identity'
import { useChatStore } from '@/store/chat-store'
import { sandboxApi, type Sandbox, type Result, type Entry } from './api'

const button = 'rounded-lg border border-neutral-200 px-3 py-2 font-medium hover:bg-neutral-100 disabled:opacity-50'
const primary = 'rounded-lg bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50'
const message = (error: unknown) => error instanceof Error ? error.message : 'Request failed'

export default function Sandboxes() {
  const { identity, authLoading, authError } = useIdentity()
  const { openonionApiKey, userProfile } = useChatStore()
  return <ChatLayout>
    <div className="flex-1 overflow-y-auto bg-white text-sm text-neutral-900">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:p-10">
        <h1 className="text-2xl font-semibold tracking-tight">Agent sandboxes</h1>
        <p className="mt-1 mb-6 text-neutral-600">Private to your signed-in identity. Outbound network access is blocked.</p>
        {authError ? <p role="alert">{authError}</p>
          : identity && !authLoading && userProfile?.public_key === identity.address && openonionApiKey
            ? <Workspace key={identity.address} token={openonionApiKey} />
            : <p role="status">Signing in…</p>}
      </div>
    </div>
  </ChatLayout>
}

function Workspace({ token }: { token: string }) {
  const api = useMemo(() => sandboxApi(token), [token])
  const [boxes, setBoxes] = useState<Sandbox[]>([])
  const [selected, select] = useState('')
  const [busy, setBusy] = useState('Loading sandboxes…')
  const [error, setError] = useState('')
  const box = boxes.find(item => item.id === selected) ?? boxes[0]

  useEffect(() => {
    let active = true
    api.list().then(items => { if (active) setBoxes(items) })
      .catch(err => { if (active) setError(message(err)) })
      .finally(() => { if (active) setBusy('') })
    return () => { active = false }
  }, [api])

  async function perform(label: string, action: () => Promise<void>) {
    setBusy(label)
    setError('')
    try { await action() }
    catch (err) { setError(message(err)) }
    finally { setBusy('') }
  }

  function create() {
    perform('Creating sandbox…', async () => {
      const created = await api.create()
      setBoxes([created, ...boxes])
      select(created.id)
    })
  }

  function destroy(stop: boolean) {
    const warning = stop ? 'Stop this sandbox? Download files first. You cannot restart it here.'
      : 'Permanently delete this sandbox and all its files?'
    if (!window.confirm(warning)) return
    perform(stop ? 'Stopping…' : 'Deleting…', async () => {
      if (stop) {
        await api.stop(box.id)
        setBoxes(boxes.map(item => item === box ? { ...item, state: 'stopped' } : item))
      } else {
        await api.remove(box.id)
        setBoxes(boxes.filter(item => item !== box))
      }
    })
  }

  return <>
    <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 pb-4">
      <button className={primary} disabled={!!busy} onClick={create}>New sandbox</button>
      <button className={button} disabled={!!busy} aria-label="Refresh sandboxes"
        onClick={() => perform('Refreshing…', async () => setBoxes(await api.list()))}>
        <HiOutlineRefresh className="size-5" />
      </button>
      <span role="status" className="text-neutral-600">{busy}</span>
    </div>
    {error && <p role="alert" className="my-4 text-danger-700">{error}</p>}
    {!box && !busy && !error && <p className="py-10 text-neutral-600">Create a sandbox to run commands and work with files.</p>}
    {box && <div className="grid gap-6 pt-5 md:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label="Your sandboxes" className="space-y-1">
        {boxes.map(item => <button key={item.id} disabled={!!busy} aria-pressed={box === item}
          className="block w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-neutral-100 aria-pressed:bg-tint aria-pressed:text-tint-fg"
          onClick={() => { select(item.id); setError('') }}>
          <span className="block truncate font-mono">{item.id}</span>
          <span className="text-xs">{item.state ?? 'Unknown'}</span>
        </button>)}
      </nav>
      <section className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto break-all font-mono text-sm">{box.id}</h2>
          <button className={button} disabled={!!busy || box.state !== 'started'} onClick={() => destroy(true)}>Stop</button>
          <button className={button + ' text-danger-700'} disabled={!!busy} onClick={() => destroy(false)}>Delete</button>
        </div>
        {box.state === 'started'
          ? <Console key={box.id} api={api} id={box.id} busy={!!busy} perform={perform} />
          : <p className="mt-5 text-neutral-600">Commands and files require a running sandbox. Refresh to check its status.</p>}
      </section>
    </div>}
  </>
}

type ConsoleProps = {
  api: ReturnType<typeof sandboxApi>
  id: string
  busy: boolean
  perform: (label: string, action: () => Promise<void>) => Promise<void>
}

function Console({ api, id, busy, perform }: ConsoleProps) {
  const [command, setCommand] = useState('')
  const [result, setResult] = useState<Result>()
  const [folder, setFolder] = useState('.')
  const [entries, setEntries] = useState<Entry[]>([])
  const [revision, refresh] = useState(0)
  const [fileError, setFileError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api.entries(id, folder).then(files => {
      if (active) { setEntries(files); setFileError('') }
    }).catch(err => { if (active) setFileError(message(err)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, id, folder, revision])

  function browse(path: string) {
    setLoading(true)
    setFolder(path)
    refresh(n => n + 1)
  }

  function upload(file: File) {
    perform('Uploading…', async () => {
      if (file.size > 10 * 1024 * 1024) throw new Error('Choose a file up to 10 MiB.')
      if (entries.some(item => item.name === file.name) && !window.confirm('Replace the existing file?')) return
      await api.upload(id, folder + '/' + file.name, file)
      browse(folder)
    })
  }

  function open(entry: Entry) {
    const path = folder + '/' + entry.name
    if (entry.is_dir) return browse(path)
    perform('Downloading…', async () => {
      const url = URL.createObjectURL(await api.download(id, path))
      const link = document.createElement('a')
      link.href = url
      link.download = entry.name
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  }

  return <>
    <form className="mt-5" onSubmit={event => {
      event.preventDefault()
      perform('Running…', async () => {
        setResult(undefined)
        setResult(await api.run(id, command))
        browse(folder)
      })
    }}>
      <label htmlFor="command" className="font-medium">Command</label>
      <textarea id="command" className="mt-2 block w-full rounded-lg border border-neutral-300 p-3 font-mono" rows={2}
        placeholder="python -c 'print(42)'" value={command} maxLength={65536} disabled={busy}
        onChange={event => setCommand(event.target.value)} />
      <div className="my-3 flex items-center justify-between">
        <span className="text-xs text-neutral-600">New shell per run · 30s timeout</span>
        <button className={button} disabled={busy || !command.trim()}>Run</button>
      </div>
    </form>
    <div className="rounded-lg bg-code-ground p-4 text-mono-text" aria-live="polite">
      <div className="flex justify-between text-xs text-mono-text/80">Output {result && <span>Exit {result.exit_code}</span>}</div>
      <pre className="mt-2 max-h-64 min-h-16 overflow-auto whitespace-pre-wrap break-all">{result ? result.output || 'No output' : '—'}</pre>
    </div>
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <h3 className="mr-auto font-medium">Files <span className="font-normal text-neutral-600">· 10 MiB max</span></h3>
      <button className={button} disabled={busy || loading} aria-label="Refresh files" onClick={() => browse(folder)}><HiOutlineRefresh className="size-5" /></button>
      <label className={button + ' cursor-pointer focus-within:ring-2'}>Upload
        <input type="file" className="sr-only" disabled={busy || loading || !!fileError} onChange={event => {
          const file = event.target.files?.[0]
          if (file) upload(file)
          event.target.value = ''
        }} />
      </label>
    </div>
    <div className="my-2 break-all font-mono text-neutral-600">
      {folder !== '.' && <button className="mr-3 underline" disabled={busy} onClick={() => browse(folder.slice(0, folder.lastIndexOf('/')))}>Up</button>}
      {folder}/
    </div>
    {loading ? 'Loading files…' : fileError ? <p role="alert">{fileError}</p> : !entries.length ? 'Empty directory' :
      entries.map(entry => <button key={entry.name} disabled={busy} onClick={() => open(entry)}
        className="flex w-full items-center gap-2 border-t border-neutral-200 py-3 text-left hover:bg-neutral-50">
        {entry.is_dir ? <HiOutlineFolder className="size-5 shrink-0" /> : <HiOutlineDocument className="size-5 shrink-0" />}
        <span className="mr-auto break-all">{entry.name}</span>
        {!entry.is_dir && <><span className="shrink-0 text-xs text-neutral-600">{entry.size} B</span><HiOutlineDownload aria-label="Download" className="size-5 shrink-0" /></>}
      </button>)}
    <p className="mt-4 text-xs text-neutral-600">Storage is temporary. Download results before stopping.</p>
  </>
}
