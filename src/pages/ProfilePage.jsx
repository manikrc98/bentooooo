import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { loadProfileByUsername } from '../lib/supabaseQueries.js'
import { useAuth } from '../contexts/AuthContext.jsx'
import App from '../App.jsx'

export default function ProfilePage({ defaultUsername }) {
  const { username: paramUsername } = useParams()
  const username = paramUsername || defaultUsername
  const { user, profile, loading: authLoading } = useAuth()
  const [profileData, setProfileData] = useState(null)
  const [profileUserId, setProfileUserId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    async function loadProfile() {
      setLoading(true)
      const { profile: p, profileData: data } = await loadProfileByUsername(username)

      if (!p) {
        setNotFound(true)
      } else {
        setProfileData(data)
        setProfileUserId(p.id)
      }
      setLoading(false)
    }

    loadProfile()
  }, [username])

  console.log('[ProfilePage] render — loading:', loading, 'authLoading:', authLoading, 'user:', user?.email ?? null)

  if (loading || authLoading) {
    return (
      <div className="flex flex-col h-screen bg-gray-50 overflow-hidden">
        {/* TopBar skeleton */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-zinc-200 bg-white/80 shrink-0 gap-4">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded skeleton-shimmer-light" />
            <div className="w-28 h-4 rounded skeleton-shimmer-light" />
          </div>
          <div className="w-48 h-8 rounded-xl skeleton-shimmer-light" />
          <div className="w-16 h-8 rounded-xl skeleton-shimmer-light" />
        </div>

        {/* Main layout row — mirrors App.jsx layout-row */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto px-6 py-6 gap-6 layout-row">
          {/* Bio sidebar skeleton */}
          <div className="bio-sidebar shrink-0 w-full lg:w-64">
            <div className="w-24 h-24 rounded-full skeleton-shimmer-light mb-4" />
            <div className="h-6 w-2/3 rounded skeleton-shimmer-light mb-2" />
            <div className="h-3.5 w-full rounded skeleton-shimmer-light mb-1.5" />
            <div className="h-3.5 w-5/6 rounded skeleton-shimmer-light mb-1.5" />
            <div className="h-3.5 w-3/4 rounded skeleton-shimmer-light mb-6" />
            <div className="h-3 w-1/3 rounded skeleton-shimmer-light mb-2" />
            <div className="h-3.5 w-full rounded skeleton-shimmer-light mb-1.5" />
            <div className="h-3.5 w-4/5 rounded skeleton-shimmer-light" />
          </div>

          {/* Bento canvas skeleton — 4-col grid matching gridConfig */}
          <div className="flex-1 min-w-0">
            <div className="w-full max-w-4xl mx-auto">
              <div
                className="grid gap-2"
                style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gridAutoRows: '140px' }}
              >
                <div className="col-span-2 row-span-2 rounded-2xl skeleton-shimmer-light" />
                <div className="col-span-1 row-span-1 rounded-2xl skeleton-shimmer-light" />
                <div className="col-span-1 row-span-1 rounded-2xl skeleton-shimmer-light" />
                <div className="col-span-2 row-span-1 rounded-2xl skeleton-shimmer-light" />
                <div className="col-span-1 row-span-2 rounded-2xl skeleton-shimmer-light" />
                <div className="col-span-1 row-span-1 rounded-2xl skeleton-shimmer-light" />
                <div className="col-span-2 row-span-1 rounded-2xl skeleton-shimmer-light" />
                <div className="col-span-1 row-span-1 rounded-2xl skeleton-shimmer-light" />
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (notFound) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-gray-50 text-zinc-400">
        <span className="text-5xl mb-4">404</span>
        <p className="text-sm">No portfolio found for <span className="font-medium text-zinc-600">/{username}</span></p>
      </div>
    )
  }

  const isOwner = !!(user && profileUserId && user.id === profileUserId)

  return (
    <App
      profileData={profileData}
      isOwner={isOwner}
      username={username}
      profileUserId={profileUserId}
    />
  )
}
