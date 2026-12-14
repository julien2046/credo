import { useEffect, useState } from 'react';
import {
  getDataClient,
  type OrderDetails,
  type OrderSummary,
} from '@credo/platform-amplify';

const merchantAuth = { authMode: 'userPool' } as const;

export function useMerchantOrders() {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [nextToken, setNextToken] = useState<string | null>(null);
  const [request, setRequest] = useState<{ nextToken: string | null }>({
    nextToken: null,
  });
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, errors } =
          await getDataClient().queries.listMerchantOrders(
            request,
            merchantAuth
          );
        if (!active) return;
        if (errors?.length || !data) throw new Error('ORDERS_UNAVAILABLE');
        setOrders((previous) => {
          if (!request.nextToken) return data.items;
          const ids = new Set(previous.map((order) => order.id));
          return [
            ...previous,
            ...data.items.filter((order) => !ids.has(order.id)),
          ];
        });
        setNextToken(data.nextToken);
        setPhase('ready');
      } catch {
        if (active) setPhase('error');
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [request]);

  function loadPage(token: string | null) {
    setPhase('loading');
    setRequest({ nextToken: token });
  }

  return {
    orders,
    phase,
    hasMore: !!nextToken,
    refresh: () => loadPage(null),
    retry: () => loadPage(request.nextToken),
    loadMore: () => loadPage(nextToken),
  };
}

export function useMerchantOrder(id: string) {
  const [attempt, setAttempt] = useState(0);
  const [details, setDetails] = useState<OrderDetails | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'missing' | 'error'>(
    'loading'
  );

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, errors } = await getDataClient().queries.getMerchantOrder(
          { id },
          merchantAuth
        );
        if (!active) return;
        if (errors?.length || (data && data.id !== id))
          throw new Error('ORDER_UNAVAILABLE');
        setDetails(data ?? null);
        setPhase(data ? 'ready' : 'missing');
      } catch {
        if (active) setPhase('error');
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [id, attempt]);

  return {
    details,
    phase,
    retry: () => {
      setPhase('loading');
      setAttempt((value) => value + 1);
    },
  };
}
