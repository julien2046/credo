import { useEffect, useState } from 'react';
import { getDataClient, type OrderReceipt } from '@credo/platform-amplify';
import { useCart } from '../cart/cart-provider';

export function useOrderReceipt(id: string, token: string) {
  const { ready, confirmCheckout } = useCart();
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<'checking' | 'pending' | 'error' | 'ready'>('checking');
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check(remaining: number) {
      try {
        const { data, errors } = await getDataClient().queries.getOrderReceipt(
          { id, token }, { authMode: 'apiKey' }
        );
        if (!active) return;
        if (errors?.length) throw new Error('RECEIPT_UNAVAILABLE');
        if (data) {
          confirmCheckout(token);
          setReceipt(data);
          setPhase('ready');
        } else if (remaining > 0) {
          // Stripe may redirect before its signed notification has arrived.
          timer = setTimeout(() => void check(remaining - 1), 2000);
        } else setPhase('pending');
      } catch {
        if (active) setPhase('error');
      }
    }
    void check(5);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, token, ready, attempt, confirmCheckout]);

  return { receipt, phase, refresh: () => {
    setPhase('checking');
    setAttempt(value => value + 1);
  } };
}
