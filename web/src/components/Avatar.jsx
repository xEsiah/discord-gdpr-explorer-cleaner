import { useState } from 'react'
import { Hash, Users } from 'lucide-react'
import { cx, initials } from '../utils.js'

export function avatarHue(id) {
  const text = String(id || '')
  let hash = 0
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 360
  }
  return hash
}

/**
 * Avatar avec image (CDN Discord ou fichier local du pack) et repli sur les
 * initiales ou une icône de type de conversation.
 */
export default function Avatar({
  url,
  name,
  id,
  type = 'dm',
  className = '',
  iconSize = 18,
  style,
}) {
  const [failed, setFailed] = useState(false)
  const showImage = Boolean(url) && !failed
  const colored = !showImage && (type === 'dm' || type === 'user')
  return (
    <span
      className={cx(className, showImage && 'avatar-has-image')}
      style={{
        ...(colored
          ? { background: `hsl(${avatarHue(id || name)} 48% 40%)` }
          : null),
        ...style,
      }}
    >
      {showImage ? (
        <img
          className="avatar-img"
          src={url}
          alt={name ? `Avatar de ${name}` : ''}
          loading="lazy"
          width="64"
          height="64"
          onError={() => setFailed(true)}
        />
      ) : type === 'server' ? (
        <Hash size={iconSize} />
      ) : type === 'group' ? (
        <Users size={iconSize} />
      ) : (
        initials(name)
      )}
    </span>
  )
}
