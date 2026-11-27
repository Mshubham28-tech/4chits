import { ConnectionQuality, Room, RoomEvent, Track } from 'livekit-client'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { getVideoToken, socket } from './socket'

// Phase 3 video (DECISIONS.md Phase 0 Round 3 + Phase 3 kickoff): LiveKit, private room
// per game, camera on by default with an audio-only fallback, adaptive quality, never recorded.

export type VideoStatus = 'idle' | 'connecting' | 'video' | 'audio-only' | 'listening' | 'unavailable' | 'error'

// Tells the server this socket's video session ended, so the budget meter stops counting it.
function reportVideoLeft() {
  socket.emit('video_left')
}
export type JoinMode = 'video' | 'audio'

export interface VideoApi {
  status: VideoStatus
  room: Room | null
  /** Bumps whenever tracks/participants change so tiles re-render. */
  version: number
  poorConnection: boolean
  micOn: boolean
  camOn: boolean
  error: string | null
  join: (mode: JoinMode) => Promise<void>
  leave: () => void
  toggleMic: () => Promise<void>
  toggleCam: () => Promise<void>
}

const MODE_KEY = '4chits:videoMode'

function savedMode(): JoinMode | null {
  try {
    const v = sessionStorage.getItem(MODE_KEY)
    return v === 'video' || v === 'audio' ? v : null
  } catch {
    return null
  }
}

function saveMode(mode: JoinMode | null) {
  try {
    if (mode) sessionStorage.setItem(MODE_KEY, mode)
    else sessionStorage.removeItem(MODE_KEY)
  } catch {
    // ignore
  }
}

export function useVideoSession(enabled: boolean): VideoApi {
  const [status, setStatus] = useState<VideoStatus>('idle')
  const [version, setVersion] = useState(0)
  const [poorConnection, setPoor] = useState(false)
  const [micOn, setMicOn] = useState(false)
  const [camOn, setCamOn] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const roomRef = useRef<Room | null>(null)
  const joiningRef = useRef(false)

  const bump = useCallback(() => setVersion((v) => v + 1), [])

  const leave = useCallback(() => {
    const room = roomRef.current
    roomRef.current = null
    if (room) {
      room.removeAllListeners()
      void room.disconnect(true)
      reportVideoLeft()
    }
    document.querySelectorAll('audio[data-4chits]').forEach((el) => el.remove())
    setStatus('idle')
    setMicOn(false)
    setCamOn(false)
    setPoor(false)
    saveMode(null)
  }, [])

  const join = useCallback(
    async (mode: JoinMode) => {
      if (joiningRef.current || roomRef.current) return
      joiningRef.current = true
      setError(null)
      setStatus('connecting')
      try {
        const t = await getVideoToken()
        if (!t.ok) {
          if (t.error === 'video-not-configured' || t.error === 'video-limit') {
            setStatus('unavailable')
          } else {
            setError(t.error)
            setStatus('error')
          }
          return
        }

        const room = new Room({ adaptiveStream: true, dynacast: true })
        roomRef.current = room

        room
          .on(RoomEvent.ParticipantConnected, bump)
          .on(RoomEvent.ParticipantDisconnected, bump)
          .on(RoomEvent.TrackMuted, bump)
          .on(RoomEvent.TrackUnmuted, bump)
          .on(RoomEvent.LocalTrackPublished, bump)
          .on(RoomEvent.LocalTrackUnpublished, bump)
          .on(RoomEvent.TrackSubscribed, (track) => {
            if (track.kind === Track.Kind.Audio) {
              const el = track.attach()
              el.setAttribute('data-4chits', '1')
              document.body.appendChild(el)
            }
            bump()
          })
          .on(RoomEvent.TrackUnsubscribed, (track) => {
            track.detach().forEach((el) => el.remove())
            bump()
          })
          .on(RoomEvent.ConnectionQualityChanged, (q, p) => {
            if (p.isLocal) setPoor(q === ConnectionQuality.Poor || q === ConnectionQuality.Lost)
          })
          .on(RoomEvent.Disconnected, () => {
            if (roomRef.current === room) {
              reportVideoLeft()
              roomRef.current = null
              setStatus('idle')
              setMicOn(false)
              setCamOn(false)
            }
          })

        await room.connect(t.url, t.token)

        let cam = false
        let mic = false
        if (mode === 'video') {
          try {
            await room.localParticipant.setCameraEnabled(true)
            cam = true
          } catch {
            // No camera / permission denied: fall through to audio-only.
          }
        }
        try {
          await room.localParticipant.setMicrophoneEnabled(true)
          mic = true
        } catch {
          // No mic / denied: they can still watch and listen.
        }
        setCamOn(cam)
        setMicOn(mic)
        setStatus(cam ? 'video' : mic ? 'audio-only' : 'listening')
        saveMode(mode)
        bump()
      } catch (e) {
        roomRef.current?.removeAllListeners()
        void roomRef.current?.disconnect(true)
        roomRef.current = null
        reportVideoLeft()
        setError(e instanceof Error ? e.message : 'Could not connect video.')
        setStatus('error')
      } finally {
        joiningRef.current = false
      }
    },
    [bump],
  )

  const toggleMic = useCallback(async () => {
    const room = roomRef.current
    if (!room) return
    const next = !room.localParticipant.isMicrophoneEnabled
    try {
      await room.localParticipant.setMicrophoneEnabled(next)
      setMicOn(next)
    } catch {
      setError('Could not use the microphone.')
    }
  }, [])

  const toggleCam = useCallback(async () => {
    const room = roomRef.current
    if (!room) return
    const next = !room.localParticipant.isCameraEnabled
    try {
      await room.localParticipant.setCameraEnabled(next)
      setCamOn(next)
      setStatus(next ? 'video' : 'audio-only')
    } catch {
      setError('Could not use the camera.')
    }
  }, [])

  // Returning players (e.g. after a refresh) who already chose video/audio reconnect automatically:
  // the browser remembers camera permission, so there is no second prompt.
  useEffect(() => {
    if (!enabled) return
    const mode = savedMode()
    if (mode) void join(mode)
  }, [enabled, join])

  useEffect(() => leave, [leave])

  return { status, room: roomRef.current, version, poorConnection, micOn, camOn, error, join, leave, toggleMic, toggleCam }
}

const VideoContext = createContext<VideoApi | null>(null)

export function VideoProvider({ value, children }: { value: VideoApi; children: ReactNode }) {
  return <VideoContext.Provider value={value}>{children}</VideoContext.Provider>
}

export function useVideo(): VideoApi | null {
  return useContext(VideoContext)
}
