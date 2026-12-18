import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { MERCHANT_GROUP } from '@credo/shared';
import { z } from 'zod';

const operation = z.object({ name: z.string().min(1) });
const orderOutputs = z.object({
  auth: z.object({
    user_pool_id: z.string().min(1),
    groups: z
      .array(z.record(z.object({})))
      .refine((groups) =>
        groups.some((group) => Object.hasOwn(group, MERCHANT_GROUP))
      ),
  }),
  data: z.object({
    url: z.string().url(),
    api_key: z.string().min(1),
    model_introspection: z.object({
      queries: z.object({
        quoteCheckout: operation,
        getOrderReceipt: operation,
        listMerchantOrders: operation,
        getMerchantOrder: operation,
      }),
      mutations: z.object({
        startTestCheckout: operation,
        updateOrderFulfillment: operation,
      }),
    }),
  }),
  custom: z.object({
    ordersTableName: z.string().min(1),
    stripeWebhookUrl: z.string().refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return (
        url.protocol === 'https:' && url.pathname === '/api/stripe/webhook'
      );
    }),
  }),
});

export function missingOrderConfig(input: unknown): string[] {
  const result = orderOutputs.safeParse(input);
  if (result.success) return [];
  // Never print configuration values, especially the AppSync key.
  return result.error.issues.map(({ path }) => {
    const field = path.join('.');
    if (field === 'auth.groups') return 'auth.groups (' + MERCHANT_GROUP + ')';
    if (field === 'custom') return 'custom (stripeWebhookUrl, ordersTableName)';
    return field || 'amplify_outputs.json';
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const file = new URL('../../../amplify_outputs.json', import.meta.url);
    const missing = missingOrderConfig(
      JSON.parse(await readFile(file, 'utf8'))
    );
    if (missing.length) {
      console.error('Configuration des commandes absente ou invalide :');
      for (const field of missing) console.error('  - ' + field);
      console.error(
        'Vérifier la sandbox et régénérer amplify_outputs.json. Voir docs/cart.md.'
      );
      process.exitCode = 1;
    } else {
      console.log(
        'Configuration locale des commandes présente. Stripe, les droits du compte et SES restent à tester.'
      );
    }
  } catch {
    console.error(
      'amplify_outputs.json absent ou illisible. Voir docs/cart.md.'
    );
    process.exitCode = 1;
  }
}
