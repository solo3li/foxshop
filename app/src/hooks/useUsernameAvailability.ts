import { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';

export type AvailabilityState = 'idle' | 'checking' | 'available' | 'taken' | 'unknown';

/**
 * Debounced username availability probe against POST /auth/check-identifier/ (field=username).
 * Only fires when the username is locally valid. Network failures degrade to 'unknown' silently.
 */
export function useUsernameAvailability(username: string, locallyValid: boolean, delayMs = 500) {
  const [state, setState] = useState<AvailabilityState>('idle');
  const seq = useRef(0);

  useEffect(() => {
    const value = (username || '').trim();
    if (!locallyValid || !value) {
      seq.current += 1;
      setState('idle');
      return;
    }
    setState('checking');
    const current = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const res = await api.post<{ exists: boolean }>('/api/v1/auth/check-identifier/', {
          identifier: value,
          field: 'username',
        });
        if (current !== seq.current) return;
        if (res.data && typeof res.data.exists === 'boolean') {
          setState(res.data.exists ? 'taken' : 'available');
        } else {
          setState('unknown');
        }
      } catch {
        if (current === seq.current) setState('unknown');
      }
    }, delayMs);
    return () => clearTimeout(t);
  }, [username, locallyValid, delayMs]);

  return state;
}
