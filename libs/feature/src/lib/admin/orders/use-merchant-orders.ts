import { useCallback, useEffect, useState } from 'react';
import type { FulfillmentStatus } from '@credo/shared';
import {
  getDataClient,
  type OrderDetails,
  type OrderSummary,
  type FulfillmentUpdate,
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

  const onStatus = useCallback((id: string, fulfillmentStatus: FulfillmentStatus) => {
    setOrders(items => items.map(item => item.id === id ? { ...item, fulfillmentStatus } : item));
  }, []);

  return {
    orders,
    onStatus,
    phase,
    hasMore: !!nextToken,
    refresh: () => loadPage(null),
    retry: () => loadPage(request.nextToken),
    loadMore: () => loadPage(nextToken),
  };
}

export function useMerchantOrder(id: string, onStatus: (id: string, status: FulfillmentStatus) => void) {
  const [attempt, setAttempt] = useState(0);
  const [details, setDetails] = useState<OrderDetails | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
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
        if (data) onStatus(id, data.fulfillment.fulfillmentStatus);
        setPhase(data ? 'ready' : 'missing');
      } catch {
        if (active) setPhase('error');
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [id, attempt, onStatus]);

  async function advance(change: Omit<FulfillmentUpdate, 'id' | 'expected'>) {
    if (!details || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const { data, errors } = await getDataClient().mutations.updateOrderFulfillment({
        id, expected: details.fulfillment.fulfillmentStatus, ...change,
      }, merchantAuth);
      if (errors?.length || !data) throw new Error(errors?.[0]?.message);
      setDetails({ ...details, fulfillment: data });
      onStatus(id, data.fulfillmentStatus);
    } catch (error) {
      setSaveError(error instanceof Error && error.message.includes('ORDER_CHANGED')
        ? 'La commande a changé. Actualisez la fiche.'
        : 'Mise à jour non confirmée. Vérifiez la commande avant de réessayer.');
    } finally {
      setSaving(false);
    }
  }

  return {
    details,
    phase,
    saving,
    saveError,
    advance,
    retry: () => {
      setSaveError('');
      setDetails(null);
      setPhase('loading');
      setAttempt((value) => value + 1);
    },
  };
}
