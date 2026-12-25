import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { formatLiveClockDateTime } from '../utils/qatarDate';

interface LiveClockBadgeProps {
  variant?: 'header' | 'dashboard' | 'inline';
  className?: string;
}

/**
 * Self-contained live real-time digital clock showing Date + Time with ticking seconds
 * (e.g. "28 Nov 2026 | 03:15:42 PM") using local system/branch time.
 * Keeps its own 1-second timer with cleanup so parent ERP screens never re-render every second.
 */
export const LiveClockBadge: React.FC<LiveClockBadgeProps> = ({
  variant = 'header',
  className = '',
}) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const formatted = formatLiveClockDateTime(now);

  if (variant === 'dashboard') {
    return (
      <div
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-950 border border-slate-700 dark:border-cyan-500/40 text-white shadow-sm shrink-0 ${className}`}
        title="Live System Date & Time"
      >
        <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span className="font-mono text-[11px] font-bold tracking-tight tabular-nums whitespace-nowrap ltr-keep">
          {formatted}
        </span>
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <span
        className={`font-mono font-bold tabular-nums whitespace-nowrap ltr-keep ${className}`}
      >
        {formatted}
      </span>
    );
  }

  return (
    <div
      className={`hidden md:inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-slate-100 dark:bg-slate-800/95 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 shrink-0 ${className}`}
      title="Live System Date & Time"
    >
      <Clock className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
      <span className="font-mono text-[10.5px] font-bold tracking-tight tabular-nums whitespace-nowrap ltr-keep">
        {formatted}
      </span>
    </div>
  );
};
