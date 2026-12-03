import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

// null when env is missing: RequireAuth then shows a config error instead of the app (fail closed).
export const supabase = url && key ? createClient(url, key) : null
