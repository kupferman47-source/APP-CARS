import { useState } from 'react';
import { CarFront } from 'lucide-react';

interface VehicleImageProps {
  src?: string;
  alt: string;
  title?: string;
  subtitle?: string;
  className?: string;
}

export function VehicleImage({
  src,
  alt,
  title,
  subtitle,
  className = 'w-full h-full object-cover',
}: VehicleImageProps) {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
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

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
