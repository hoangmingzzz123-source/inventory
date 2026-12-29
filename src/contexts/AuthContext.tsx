import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react"
import type { Session, User } from "@supabase/supabase-js"
import { supabase } from "../lib/supabase"

interface Profile {
  id: string
  email: string
  full_name: string | null
  role: string
  org_id: string
}

interface AuthCtx {
  session: Session | null
  user: User | null
  profile: Profile | null
  profileError: string | null
  loading: boolean
  permissions: Record<string, boolean>
  can: (module: string, action: string) => boolean
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signUp: (
    email: string,
    password: string,
    fullName: string,
    orgName: string,
    inviteToken?: string | null,
  ) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [permissions, setPermissions] = useState<Record<string, boolean>>({})

  useEffect(() => {
    // SIGNED_IN also fires on tab focus. Only an identity change should
    // replace the workspace. Ignore old profile responses after sign-out.
    let identity: string | null | undefined
    let generation = 0
    async function hydrate(id: string, ticket: number) {
      try {
        const db = supabase as any
        const { data, error } = await db
          .from("profiles")
          .select("*")
          .eq("id", id)
          .single()
        if (error || !data)
          throw error ?? new Error("Authenticated profile was not found.")
        let grants: Record<string, boolean> = {}
        if (String(data.role).toLowerCase() !== "admin" && data.org_id) {
          const roles = await db
            .from("roles")
            .select("id")
            .eq("org_id", data.org_id)
            .ilike("code", data.role)
            .limit(1)
          if (roles.error) throw roles.error
          const roleId = roles.data?.[0]?.id
          if (!roleId)
            throw new Error(
              `Role "${data.role}" is not configured for this organization.`,
            )
          const permissions = await db
            .from("role_permissions")
            .select("module, action, allowed")
            .eq("role_id", roleId)
          if (permissions.error) throw permissions.error
          grants = Object.fromEntries(
            (permissions.data ?? [])
              .filter((row: any) => row.allowed)
              .map((row: any) => [
                `${String(row.module).toLowerCase()}:${String(row.action).toLowerCase()}`,
                true,
              ]),
          )
        }
        if (ticket !== generation) return
        setProfile(data)
        setPermissions(grants)
        setProfileError(null)
      } catch (error: any) {
        if (ticket === generation)
          setProfileError(error?.message ?? String(error))
      } finally {
        if (ticket === generation) setLoading(false)
      }
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, next) => {
      const id = next?.user.id ?? null
      setSession(next)
      if (identity === id && event !== "USER_UPDATED") return
      const changed = identity !== id
      identity = id
      const ticket = ++generation
      setUser(next?.user ?? null)
      if (changed) {
        setProfile(null)
        setProfileError(null)
        setPermissions({})
        setLoading(Boolean(id))
      }
      if (id)
        queueMicrotask(() => {
          if (ticket === generation) void hydrate(id, ticket)
        })
    })
    return () => {
      generation++
      subscription.unsubscribe()
    }
  }, [])

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })
    return { error: error?.message ?? null }
  }

  const signUp = async (
    email: string,
    password: string,
    fullName: string,
    orgName: string,
    inviteToken?: string | null,
  ) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          org_name: orgName,
          ...(inviteToken ? { invite_token: inviteToken } : {}),
        },
      },
    })
    return { error: error?.message ?? null }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
  }

  const can = useCallback(
    (module: string, action: string) => {
      if (!user) return true
      if (String(profile?.role ?? "").toLowerCase() === "admin") return true
      return Boolean(
        permissions[`${module.toLowerCase()}:${action.toLowerCase()}`],
      )
    },
    [user, profile?.role, permissions],
  )

  return (
    <Ctx.Provider
      value={{
        session,
        user,
        profile,
        profileError,
        loading,
        permissions,
        can,
        signIn,
        signUp,
        signOut,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error("useAuth must be inside AuthProvider")
  return ctx
}
