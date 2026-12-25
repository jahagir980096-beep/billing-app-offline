import { useEffect, useState } from 'react';
import { getQatarTodayYmd } from '../utils/qatarDate';

/**
 * Live shop-timezone "Today" date key (YYYY-MM-DD, Asia/Qatar).
 * Automatically detects midnight rollover while the app remains open across days
 * so live Today views reset cleanly to the new day without carrying over prior days.
 */
export function useShopTodayYmd(): string {
  const [todayYmd, setTodayYmd] = useState<string>(() => getQatarTodayYmd());

  useEffect(() => {
    const syncToday = () => {
      const current = getQatarTodayYmd();
      setTodayYmd((prev) => (prev === current ? prev : current));
    };

    syncToday();
    const timer = window.setInterval(syncToday, 30_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncToday();
    };
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return todayYmd;
}
