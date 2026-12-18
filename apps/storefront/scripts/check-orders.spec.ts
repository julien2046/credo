import { describe, expect, it } from 'vitest';
import { missingOrderConfig } from './check-orders';

const outputs = {
  auth: { user_pool_id: 'test', groups: [{ MERCHANT: { precedence: 0 } }] },
  data: {
    url: 'https://example.org/graphql',
    api_key: 'test-key',
    model_introspection: {
      queries: {
        quoteCheckout: { name: 'quoteCheckout' },
        getOrderReceipt: { name: 'getOrderReceipt' },
        listMerchantOrders: { name: 'listMerchantOrders' },
        getMerchantOrder: { name: 'getMerchantOrder' },
      },
      mutations: {
        startTestCheckout: { name: 'startTestCheckout' },
        updateOrderFulfillment: { name: 'updateOrderFulfillment' },
      },
    },
  },
  custom: {
    ordersTableName: 'TestOrders',
    stripeWebhookUrl: 'https://example.org/api/stripe/webhook',
  },
};

describe('diagnostic des commandes', () => {
  it('accepte une configuration complète sans exiger SES', () => {
    expect(missingOrderConfig(outputs)).toEqual([]);
  });

  it('repère un ancien backend catalogue sans afficher les valeurs', () => {
    const missing = missingOrderConfig({
      auth: { ...outputs.auth, groups: [] },
      data: { ...outputs.data, model_introspection: { queries: {} } },
    });
    expect(missing).toContain('auth.groups (MERCHANT)');
    expect(missing).toContain(
      'data.model_introspection.queries.getOrderReceipt'
    );
    expect(missing).toContain('data.model_introspection.mutations');
    expect(missing).toContain('custom (stripeWebhookUrl, ordersTableName)');
    expect(missing.join(' ')).not.toContain(outputs.data.api_key);
  });

  it('refuse une URL de retour boutique à la place du webhook Stripe', () => {
    expect(
      missingOrderConfig({
        ...outputs,
        custom: {
          ...outputs.custom,
          stripeWebhookUrl: 'http://localhost:4200',
        },
      })
    ).toEqual(['custom.stripeWebhookUrl']);
  });
});
