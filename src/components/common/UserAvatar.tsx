'use client';

export interface AvatarUser {
  username?: string | null;
  email?: string | null;
  avatar?: string | null;
}

export function avatarHue(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

export function UserAvatar({
  user,
  size = 32,
  fontPx,
  className,
}: {
  user: AvatarUser | null | undefined;
  size?: number;
  fontPx?: number;
  className?: string;
}) {
  const name = user?.username || user?.email || '?';
  const hue = avatarHue(name);
  return (
    <span
      className={className}
      style={{
        display: 'inline-flex', width: size, height: size, borderRadius: '50%',
        overflow: 'hidden', flexShrink: 0, background: 'var(--bg-3)',
      }}
      aria-hidden="true"
    >
      {user?.avatar ? (
        <img src={user.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        <span
          className="avatar-initials"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: '100%', height: '100%', color: '#fff', fontWeight: 700,
            fontSize: fontPx ?? Math.round(size * 0.42),
            background: `linear-gradient(135deg, hsl(${hue},55%,38%), hsl(${(hue + 30) % 360},60%,48%))`,
          }}
        >
          {name[0]?.toUpperCase() || '?'}
        </span>
      )}
    </span>
  );
}
export default UserAvatar;
