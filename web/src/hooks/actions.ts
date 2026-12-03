// Writes and lookups for reply + assignment (Phase 4). Every rule is enforced server-side; the UI only mirrors it.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const db = supabase! // only used under RequireAuth

export type Template = { id: string; name: string; language: string; body: string; approval_state: string }
export type Staff = { user_id: string; name: string; role: string }

export function useTemplates() {
  const [templates, setTemplates] = useState<Template[]>([])
  useEffect(() => {
    // RLS: agents only get approved templates; admins get all, so filter here too.
    db.from('wa_templates').select('id,name,language,body,approval_state').eq('approval_state', 'approved').order('name')
      .then(({ data }) => setTemplates((data as Template[]) ?? []))
  }, [])
  return templates
}

export function useStaff() {
  const [staff, setStaff] = useState<Staff[]>([])
  useEffect(() => {
    db.from('profiles').select('user_id,name,role').eq('active', true).order('name')
      .then(({ data }) => setStaff((data as Staff[]) ?? []))
  }, [])
  return staff
}

export type SendResult = { ok: true; status: string; error: string | null; message_id: string } | { ok: false; error: string }

async function callSend(body: Record<string, unknown>): Promise<SendResult> {
  const { data, error } = await db.functions.invoke('wa-send', { body })
  if (error) {
    // functions.invoke hides the JSON body of non-2xx responses in error.context
    // deno-lint-ignore no-explicit-any
    const ctx = (error as any).context
    const msg = ctx && typeof ctx.json === 'function' ? (await ctx.json().catch(() => null))?.error : null
    return { ok: false, error: msg ?? error.message }
  }
  // 200 with status 'failed' means stored but Meta rejected it; the thread shows the failure and Retry.
  return { ok: true, status: data.status, error: data.error ?? null, message_id: data.message_id as string }
}

export const sendText = (conversation_id: string, text: string) => callSend({ conversation_id, text })
export const sendTemplate = (conversation_id: string, template_id: string, params: string[] = []) =>
  callSend({ conversation_id, template_id, params })

// Meta body placeholders are {{1}}, {{2}} ... ; returns how many values a template needs.
export const templateVarCount = (body: string) => Math.max(0, ...[...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])))
export const fillTemplate = (body: string, params: string[]) => body.replace(/\{\{(\d+)\}\}/g, (_, n) => params[Number(n) - 1]?.trim() || `{{${n}}}`)
export const retryMessage = (retry_message_id: string) => callSend({ retry_message_id })

async function rpc(fn: string, args: Record<string, unknown>): Promise<string | null> {
  const { error } = await db.rpc(fn, args)
  return error ? error.message : null
}
export const claimConversation = (id: string) => rpc('claim_conversation', { p_id: id })
export const releaseConversation = (id: string) => rpc('release_conversation', { p_id: id })
export const assignConversation = (id: string, assignee: string | null) => rpc('assign_conversation', { p_id: id, p_assignee: assignee })
