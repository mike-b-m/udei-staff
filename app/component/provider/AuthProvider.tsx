"use client"

import { createContext, useContext, useEffect, useState } from "react"
import {supabase} from "../db";
import Link from "next/link";
import {Loading2} from "@/app/component/loading/loading";
import { useRouter } from "next/navigation"

type AuthContextType = {
  user: any
  role: string | null
  loading: boolean
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  role: null,
  loading: true,
})

export function AuthProvider({ children }: { children: React.ReactNode }) {

  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const [role, setRole] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const getUser = async () => {
      const { data, error } = await supabase.auth.getUser()

      setUser(data.user)
      if (error) console.error(error.message)
      if (data.user) {
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("role, disabled_at")
          .eq("id", data.user.id)
          .single()

        if (profileError) {
          console.error('Unable to load the signed-in user profile:', profileError.message)
          setRole(null)
        } else if (profile?.disabled_at) {
          const { error: signOutError } = await supabase.auth.signOut()
          if (signOutError) console.error('Unable to sign out a disabled account:', signOutError.message)
          setUser(null)
          setRole(null)
          router.replace('/login?error=account-unavailable')
        } else {
          setRole(profile?.role ?? null)
        }
      }

      setLoading(false)
    }

    getUser()
  }, [router])

  return (<div>
    <AuthContext.Provider value={{ user, role, loading }}>
      {children} 
    </AuthContext.Provider>
    </div>
  )
}

export const useAuth = () => useContext(AuthContext)