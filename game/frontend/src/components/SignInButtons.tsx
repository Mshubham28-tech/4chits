import { useState } from 'react'
import { useAuth, type Provider } from '../lib/auth'

// "Continue with Google / Facebook". Renders nothing until accounts are set up, so guests never see a broken button.
export default function SignInButtons() {
  const auth = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Provider | null>(null)

  if (!auth.configured || auth.session) return null

  async function go(p: Provider) {
    setBusy(p)
    setError(null)
    const err = await auth.signIn(p) // on success the browser leaves for Google/Facebook
    if (err) {
      setError(err)
      setBusy(null)
    }
  }

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {auth.providers.includes('google') && (
          <button className="btn btn-primary" disabled={busy !== null} onClick={() => go('google')}>
            {busy === 'google' ? 'Opening Google…' : 'Continue with Google'}
          </button>
        )}
        {auth.providers.includes('facebook') && (
          <button
            className={auth.providers.includes('google') ? 'btn btn-ghost' : 'btn btn-primary'}
            disabled={busy !== null}
            onClick={() => go('facebook')}
          >
            {busy === 'facebook' ? 'Opening Facebook…' : 'Continue with Facebook'}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" style={{ color: '#b3261e', fontSize: '0.85rem', margin: '10px 0 0' }}>
          {error}
        </p>
      )}
      <p style={{ fontSize: '0.78rem', color: '#6f6178', margin: '10px 0 0' }}>
        Sign in to save your scores and join the leaderboard. By signing in you agree to our{' '}
        <a href="/terms.html">Terms</a> and <a href="/privacy.html">Privacy Policy</a>.
      </p>
    </div>
  )
}
