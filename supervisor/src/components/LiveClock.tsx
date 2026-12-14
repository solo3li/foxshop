import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

export const LiveClock: React.FC<{ className?: string }> = React.memo(({ className = '' }) => {
  const [time, setTime] = useState<string>(() =>
    new Date().toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setTime(
        new Date().toLocaleTimeString('ar-EG', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div
      className={`flex items-center gap-1.5 text-slate-700 text-xs font-mono bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200 ${className}`}
    >
      <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
      <span>{time}</span>
    </div>
  );
});

LiveClock.displayName = 'LiveClock';
