import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

const STAFF_ROLES = ['admin', 'editor', 'administration', 'prof']

export async function DELETE(request: Request) {
  let profileId: unknown
  try {
    ({ profileId } = await request.json())
  } catch {
    return NextResponse.json({ error: 'Identifiant de compte invalide.' }, { status: 400 })
  }

  if (typeof profileId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId)) {
    return NextResponse.json({ error: 'Identifiant de compte invalide.' }, { status: 400 })
  }
  const targetId = profileId.toLowerCase()

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json({ error: 'Configuration Supabase URL/clé publique manquante.' }, { status: 500 })
  }
  if (!serviceRoleKey) {
    return NextResponse.json({
      error: 'La suppression définitive nécessite SUPABASE_SERVICE_ROLE_KEY dans la configuration serveur.',
    }, { status: 500 })
  }

  const cookieStore = await cookies()
  const sessionClient = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
      },
    },
  })
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: { user }, error: authError } = await sessionClient.auth.getUser()
  if (authError || !user) {
    if (authError) console.error('Account deletion authentication failed:', authError.message)
    return NextResponse.json({ error: 'Authentification requise.' }, { status: 401 })
  }

  const { data: actorProfile, error: actorError } = await sessionClient
    .from('profiles')
    .select('role, disabled_at')
    .eq('id', user.id)
    .maybeSingle()
  if (actorError) {
    console.error('Unable to verify account deletion permissions:', actorError.message)
    return NextResponse.json({ error: 'Impossible de vérifier les autorisations.' }, { status: 500 })
  }
  if (!actorProfile || actorProfile.disabled_at || !['admin', 'administration'].includes(actorProfile.role)) {
    return NextResponse.json({ error: 'Vous n’êtes pas autorisé à gérer les comptes.' }, { status: 403 })
  }
  if (targetId === user.id.toLowerCase()) {
    return NextResponse.json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' }, { status: 400 })
  }

  const { data: targetProfile, error: targetError } = await adminClient
    .from('profiles')
    .select('id, full_name, role, disabled_at, auth_deleted_at')
    .eq('id', targetId)
    .maybeSingle()
  if (targetError) {
    console.error('Unable to load account to delete:', targetError.message)
    return NextResponse.json({ error: 'Impossible de charger ce compte.' }, { status: 500 })
  }
  if (!targetProfile || !STAFF_ROLES.includes(targetProfile.role)) {
    return NextResponse.json({ error: 'Compte du personnel introuvable.' }, { status: 404 })
  }
  if (targetProfile.auth_deleted_at) {
    return NextResponse.json({ error: 'Ce compte a déjà été supprimé.' }, { status: 409 })
  }

  if (targetProfile.role === 'admin' && !targetProfile.disabled_at) {
    const { count, error: countError } = await adminClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'admin')
      .is('disabled_at', null)
      .is('auth_deleted_at', null)
    if (countError) {
      console.error('Unable to verify active administrator count before deletion:', countError.message)
      return NextResponse.json({ error: 'Impossible de vérifier les comptes administrateurs.' }, { status: 500 })
    }
    if (count === null) {
      return NextResponse.json({ error: 'Impossible de vérifier les comptes administrateurs.' }, { status: 500 })
    }
    if (count <= 1) {
      return NextResponse.json({ error: 'Le dernier compte administrateur ne peut pas être supprimé.' }, { status: 409 })
    }
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(targetId, false)
  if (deleteError) {
    console.error('Unable to permanently delete staff account:', deleteError.message)
    return NextResponse.json({ error: `Impossible de supprimer ce compte : ${deleteError.message}` }, { status: 500 })
  }

  return NextResponse.json({ success: true, archived: true })
}
