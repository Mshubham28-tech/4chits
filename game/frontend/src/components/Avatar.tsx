// Profile photo from Google/Facebook, or the first letter of the name if there's no photo.
export default function Avatar({ url, name, size = 36 }: { url?: string | null; name: string; size?: number }) {
  const style = { width: size, height: size, borderRadius: '50%', flex: 'none' as const }
  if (url) {
    return <img src={url} alt="" referrerPolicy="no-referrer" style={{ ...style, objectFit: 'cover' }} />
  }
  return (
    <span
      aria-hidden="true"
      style={{
        ...style,
        background: 'var(--purple-600)',
        color: '#fff',
        fontWeight: 800,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size * 0.45,
      }}
    >
      {(name[0] ?? '?').toUpperCase()}
    </span>
  )
}
