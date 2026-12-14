import { useEffect, useRef, useState } from 'react';

export function useCountdown({ targetIso, serverOffsetMs = 0, onExpire }) {
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const expiredNotifiedRef = useRef(false);

  const computeRemaining = () => {
    if (!targetIso) return 0;
    const targetMs = new Date(targetIso).getTime();
    const estimatedServerNow = Date.now() + serverOffsetMs;
    return Math.max(0, targetMs - estimatedServerNow);
  };

  const [remainingMs, setRemainingMs] = useState(computeRemaining);

  useEffect(() => {
    expiredNotifiedRef.current = false;
    setRemainingMs(computeRemaining());

    if (!targetIso) return undefined;

    const id = setInterval(() => {
      const next = computeRemaining();
      setRemainingMs(next);
      if (next <= 0 && !expiredNotifiedRef.current) {
        expiredNotifiedRef.current = true;
        clearInterval(id);
        onExpireRef.current?.();
      }
    }, 500);

    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetIso, serverOffsetMs]);

  return remainingMs;
}
