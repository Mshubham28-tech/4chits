import { Track } from 'livekit-client'
import { useEffect, useRef } from 'react'
import { useVideo } from '../lib/video'

interface Props {
  playerId: string
  name: string
  isMe: boolean
}

// One player's video tile: their camera if it's on, otherwise an initial-letter avatar.
export default function PlayerVideo({ playerId, name, isMe }: Props) {
  const video = useVideo()
  const ref = useRef<HTMLVideoElement>(null)

  const room = video?.room ?? null
  const participant = room ? (isMe ? room.localParticipant : room.getParticipantByIdentity(playerId)) : undefined
  const pub = participant?.getTrackPublication(Track.Source.Camera)
  const track = pub && !pub.isMuted ? pub.track : undefined
  const micPub = participant?.getTrackPublication(Track.Source.Microphone)
  const micMuted = !micPub || micPub.isMuted
  const connectedToVideo = !!participant

  useEffect(() => {
    const el = ref.current
    if (!track || !el) return
    track.attach(el)
    return () => {
      track.detach(el)
    }
  }, [track, video?.version])

  return (
    <>
      {track ? (
        <video ref={ref} autoPlay playsInline muted={isMe} style={isMe ? { transform: 'scaleX(-1)' } : undefined} />
      ) : (
        <div className="tile-avatar">{(name[0] ?? '?').toUpperCase()}</div>
      )}
      {connectedToVideo && (
        <span className="tile-badge">
          {micMuted ? 'mic off' : track ? 'live' : 'audio only'}
        </span>
      )}
    </>
  )
}
