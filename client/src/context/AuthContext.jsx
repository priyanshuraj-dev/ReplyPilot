import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import api from '../api/axios'

import { AuthContext } from '../hooks/useAuth'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const pendingUser = useRef(null)

  const fetchUser = useCallback(async () => {
    setLoading(true)
    try {
      pendingUser.current ??= api.get('/api/auth/user').finally(() => {
        pendingUser.current = null
      })
      const res = await pendingUser.current
      setUser(res.data.data)
      setError(null)
    } catch (err) {
      if (err.response?.status === 401) {
        setUser(null)
      } else {
        setError(err.message || 'Failed to fetch user')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchUser()
  }, [fetchUser])

  // Use useMemo to prevent unnecessary re-renders of all consumers
  const value = useMemo(() => ({
    user,
    loading,
    error,
    updateUser: setUser, // simplified
    refreshUser: fetchUser,
    isAuthenticated: !!user
  }), [user, loading, error, fetchUser])

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}
