import { useCallback, useState } from 'react';

export function useGeolocation() {
  const [status, setStatus] = useState('idle'); // idle | loading | granted | denied | error
  const [coords, setCoords] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');

  const requestLocation = useCallback(() => {
    if (!navigator?.geolocation) {
      setStatus('error');
      setErrorMessage('Browser geolocation is unavailable.');
      return;
    }

    setStatus('loading');
    setErrorMessage('');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setStatus('granted');
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus('denied');
          setErrorMessage(
            'Location permission denied. Enter your area below instead.',
          );
        } else {
          setStatus('error');
          setErrorMessage(
            'Could not determine GPS location. Enter your area below instead.',
          );
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 60_000,
      },
    );
  }, []);

  const reset = useCallback(() => {
    setStatus('idle');
    setCoords(null);
    setErrorMessage('');
  }, []);

  return { status, coords, errorMessage, requestLocation, reset };
}
