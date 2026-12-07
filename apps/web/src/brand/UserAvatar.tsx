import './user-avatar.css';
import { useState } from 'react';
import { MarkTile, markLetters } from './MarkTile.tsx';

interface UserAvatarProps {
  displayName: string;
  size?: number;
  src?: string | undefined;
}

export function UserAvatar({ displayName, size = 28, src }: UserAvatarProps) {
  const [broken, setBroken] = useState<string | null>(null);
  if (src && src !== broken) {
    return (
      <img
        className="user-avatar"
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setBroken(src)}
      />
    );
  }
  return <MarkTile letters={markLetters(displayName)} size={size} />;
}
