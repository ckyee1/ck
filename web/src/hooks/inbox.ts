// Real data for Inbox, thread and Search (Phase 3). Read-only: sending arrives in Phase 4.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

// Only rendered under RequireAuth, which blocks the app when supabase is null.
const db = supabase!

export type InboxRow = {
  id: string
  assignee: string | null
  assignee_name: string | null
  queue_id: string | null
  status: string
  last_inbound_at: string | null
  phone: string
  name: string
  account: string | null
  last_at: string | null
  preview: string | null
  last_dir: 'in' | 'out' | null
  last_status: string | null
}

export type ThreadMsg = {
  id: string
  direction: 'in' | 'out'
  type: string
  body: string | null
  status: string
  error: string | null
  created_at: string
  media: { id: string; storage_path: string; mime: string | null; filename: string | null; size_bytes: number | null }[]
}

export type SearchHit = {
  message_id: string
  conversation_id: string
  created_at: string
  type: string
  body: string | null
  filename: string | null
  storage_path: string | null
  mime: string | null
  size_bytes: number | null
  name: string
  phone: string
}

export const fmtWhen = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return hm
  const y = new Date(now.getTime() - 86400000)
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

export const initialsOf = (n: string) =>
  n.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '+6'

// Refetch on any change. shortcut: refetches the whole list on each event; fine at ~500 msgs/day, narrow if it hurts.
export function useLive<T>(table: string[], filter: string | undefined, fetcher: () => Promise<T | null>, key: string) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const fetchRef = useRef(fetcher)
  fetchRef.current = fetcher

  const seq = useRef(0)
  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const d = await fetchRef.current()
      if (mine !== seq.current) return // a newer load (or another thread) took over
      setData(d)
      setError(null)
    } catch (e) {
      if (mine !== seq.current) return
      setError(e instanceof Error ? e.message : String(e))
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    setData(null) // do not show the previous thread's messages while the new one loads
    setLoading(true)
    load()
    const bump = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(load, 250) }
    let ch = db.channel('live-' + key)
    for (const t of table) {
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t, ...(filter && t === 'messages' ? { filter } : {}) }, bump)
    }
    ch.subscribe()
    return () => { window.clearTimeout(timer.current); db.removeChannel(ch) }
  }, [load, key]) // eslint-disable-line react-hooks/exhaustive-deps

  return { data, loading, error }
}

export function useInbox() {
  const r = useLive<InboxRow[]>(['messages', 'conversations'], undefined, async () => {
    const { data, error } = await db.from('inbox').select('*').order('last_at', { ascending: false, nullsFirst: false })
    if (error) throw error
    return data as InboxRow[]
  }, 'inbox')
  return { rows: r.data ?? [], loading: r.loading, error: r.error }
}

export function useThread(convId: string | undefined) {
  const r = useLive<ThreadMsg[]>(['messages'], `conversation_id=eq.${convId}`, async () => {
    if (!convId) return []
    const { data, error } = await db
      .from('messages')
      .select('id,direction,type,body,status,error,created_at,media(id,storage_path,mime,filename,size_bytes)')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true })
    if (error) throw error
    return data as unknown as ThreadMsg[]
  }, 'thread-' + convId)
  return { messages: r.data ?? [], loading: r.loading, error: r.error }
}

// Signed URLs are short-lived (60 s); the blank window is opened synchronously so the popup blocker allows it.
export async function openMedia(path: string) {
  const w = window.open('', '_blank')
  const { data, error } = await db.storage.from('wa-media').createSignedUrl(path, 60)
  if (error || !data) { w?.close(); alert('Could not open file: ' + (error?.message ?? 'unknown error')); return }
  if (w) w.location.href = data.signedUrl
}

export function useSearch() {
  const [hits, setHits] = useState<SearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const run = useCallback(async (p: { q: string; from: string; to: string; filesOnly: boolean }) => {
    const mine = ++seq.current
    setLoading(true)
    const { data, error } = await db.rpc('search_messages', {
      p_q: p.q || null, p_from: p.from || null, p_to: p.to || null, p_files_only: p.filesOnly,
    })
    if (mine !== seq.current) return // a newer search is in flight
    setError(error ? error.message : null)
    setHits((data as SearchHit[] | null) ?? [])
    setLoading(false)
  }, [])
  return { hits, loading, error, run }
}
