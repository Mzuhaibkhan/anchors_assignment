import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';

export function useWeather(turfId, date) {
  const [loading, setLoading] = useState(true);
  const [weatherStatus, setWeatherStatus] = useState('loading');
  const [provider, setProvider] = useState(null);
  const [byStartIso, setByStartIso] = useState(() => new Map());
  const [threshold, setThreshold] = useState(60);

  const load = useCallback(async () => {
    if (!turfId || !date) return;
    setLoading(true);
    try {
      const data = await apiRequest(
        `/api/turfs/${turfId}/weather?date=${encodeURIComponent(date)}`,
        { token: null },
      );
      const map = new Map();
      for (const s of data.slots || []) {
        map.set(s.start, s);
      }
      setByStartIso(map);
      setWeatherStatus(data.status || 'unavailable');
      setProvider(data.provider ?? null);
      if (typeof data.threshold === 'number') {
        setThreshold(data.threshold);
      }
    } catch {
      setByStartIso(new Map());
      setWeatherStatus('unavailable');
      setProvider(null);
    } finally {
      setLoading(false);
    }
  }, [turfId, date]);

  useEffect(() => {
    load();
  }, [load]);

  return { loading, weatherStatus, provider, byStartIso, threshold, reload: load };
}
