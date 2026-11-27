import { useVideo } from '../lib/video'

// Consent + controls for video. Per DECISIONS.md: explain first ("live only, never recorded"),
// then the browser's own permission prompt appears only after the player taps a button.
export default function VideoBar() {
  const v = useVideo()
  if (!v) return null

  if (v.status === 'unavailable') {
    return <div className="banner">Video isn’t switched on for this server yet — you can still play, just talk over a call.</div>
  }

  if (v.status === 'idle' || v.status === 'error') {
    return (
      <div className="banner">
        <p style={{ margin: '0 0 10px' }}>
          Play face to face! Your camera and mic are shared <strong>live with the 3 other players in this room only</strong>.
          Nothing is ever recorded.
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn btn-primary" style={{ padding: '10px 18px' }} onClick={() => v.join('video')}>
            Turn on camera &amp; mic
          </button>
          <button className="btn btn-ghost" style={{ padding: '10px 18px' }} onClick={() => v.join('audio')}>
            Audio only
          </button>
        </div>
        {v.error && (
          <p role="alert" style={{ color: '#b3261e', fontSize: '0.85rem', margin: '10px 0 0' }}>
            {v.error}
          </p>
        )}
      </div>
    )
  }

  if (v.status === 'connecting') return <div className="banner">Connecting video…</div>

  return (
    <>
      {v.poorConnection && (
        <div className="banner warn">Weak connection — video may freeze or drop to audio. Moving closer to your router can help.</div>
      )}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" style={{ padding: '8px 16px' }} onClick={() => v.toggleMic()}>
          {v.micOn ? 'Mute mic' : 'Unmute mic'}
        </button>
        <button className="btn btn-ghost" style={{ padding: '8px 16px' }} onClick={() => v.toggleCam()}>
          {v.camOn ? 'Turn camera off' : 'Turn camera on'}
        </button>
        <button className="btn btn-ghost" style={{ padding: '8px 16px' }} onClick={() => v.leave()}>
          Leave video
        </button>
      </div>
    </>
  )
}
