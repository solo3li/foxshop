'use client';

import { useEffect, useRef, useState } from 'react';
import { catalogService } from '@/services/catalogService';
import { normalizeDigits, validateUsername } from '@/lib/authValidation';

export type AvailabilityStatus = 'idle' | 'checking' | 'available' | 'taken';

export function useUsernameAvailability(username: string, enabled = true) {
  const [status, setStatus] = useState<AvailabilityStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      setMessage(null);
      return;
    }

    const clean = normalizeDigits(username).trim();
    if (!clean || validateUsername(clean)) {
      setStatus('idle');
      setMessage(null);
      return;
    }

    const reqId = ++reqIdRef.current;
    setStatus('checking');
    setMessage(null);

    const timer = setTimeout(async () => {
      try {
        const res = await catalogService.checkIdentifier({
          identifier: clean,
          field: 'username',
        });
        if (reqId !== reqIdRef.current) return;
        if (res.data) {
          if (res.data.exists) {
            setStatus('taken');
            setMessage('اسم المستخدم هذا مستخدم بالفعل، جرّب اسماً آخر');
          } else {
            setStatus('available');
            setMessage('اسم المستخدم متاح');
          }
        } else {
          setStatus('idle');
          setMessage(null);
        }
      } catch {
        if (reqId === reqIdRef.current) {
          setStatus('idle');
          setMessage(null);
        }
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [username, enabled]);

  return { status, message };
}
