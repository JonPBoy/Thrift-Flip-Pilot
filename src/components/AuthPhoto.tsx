import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { fetchPrivatePhotoUrl } from '../lib/api';
import type { PhotoReference } from '../types/models';

interface AuthPhotoProps {
  photo: PhotoReference | null | undefined;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  previewSrc?: string | null;
}

export function AuthPhoto({
  photo,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel,
  previewSrc = null,
}: AuthPhotoProps) {
  const [src, setSrc] = useState<string | null>(previewSrc ?? photo?.demoUrl ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);

    if (!photo) {
      setSrc(previewSrc);
      return;
    }

    if (photo.demoUrl) {
      setSrc(photo.demoUrl);
      return;
    }

    if (previewSrc) {
      setSrc(previewSrc);
    } else {
      setSrc(null);
    }

    fetchPrivatePhotoUrl(photo.id)
      .then((objectUrl) => {
        if (active) setSrc(objectUrl);
      })
      .catch(() => {
        if (active && !previewSrc) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [photo?.id, photo?.demoUrl, previewSrc]);

  const effectiveSrc = src ?? previewSrc;

  if ((!photo && !previewSrc) || failed || !effectiveSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F3EDE3] text-[#645269] select-none ${className}`}
        aria-label={alt}
      >
        <Camera className="w-6 h-6 opacity-50 mb-1" />
        {fallbackLabel && (
          <span className="text-xs px-2 text-center line-clamp-1 opacity-75">{fallbackLabel}</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!previewSrc) setFailed(true);
      }}
      className={className}
    />
  );
}
