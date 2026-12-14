import { useState } from 'react';
import { CarFront } from 'lucide-react';

interface VehicleImageProps {
  src?: string;
  fallbackSrcs?: string[];
  alt: string;
  title?: string;
  subtitle?: string;
  className?: string;
  fit?: 'cover' | 'contain';
}

export function VehicleImage({
  src,
  fallbackSrcs,
  alt,
  title,
  subtitle,
  className = '',
  fit = 'cover',
}: VehicleImageProps) {
  const [failedSrcs, setFailedSrcs] = useState<Record<string, true>>({});

  const candidates: string[] = [];
  const rawList = [src, ...(fallbackSrcs ?? [])];
  for (const item of rawList) {
    const trimmed = typeof item === 'string' ? item.trim() : '';
    if (trimmed && !candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  }

  const activeSrc = candidates.find((candidate) => !failedSrcs[candidate]) ?? '';

  const markFailed = (badSrc: string) => {
    setFailedSrcs((prev) => (prev[badSrc] ? prev : { ...prev, [badSrc]: true }));
  };

  if (!activeSrc) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="w-full h-full bg-gradient-to-br from-slate-100 via-slate-50 to-slate-200 flex flex-col items-center justify-center p-6 text-center select-none"
      >
        <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center mb-3 text-slate-500">
          <CarFront className="w-6 h-6" strokeWidth={1.75} />
        </div>
        {title && (
          <p className="text-sm font-semibold text-slate-800 line-clamp-1">
            {title}
          </p>
        )}
        <p className="text-xs text-slate-500 mt-1">
          {subtitle || 'Aguardando fotos do proprietário'}
        </p>
      </div>
    );
  }

  if (fit === 'contain') {
    return (
      <div className="relative w-full h-full overflow-hidden bg-slate-900 flex items-center justify-center">
        <img
          src={activeSrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-45 pointer-events-none select-none"
        />
        <img
          src={activeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => markFailed(activeSrc)}
          className={`relative z-10 w-full h-full object-contain ${className}`.trim()}
        />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => markFailed(activeSrc)}
      className={className || 'w-full h-full object-cover'}
    />
  );
}
