import { defineFunction } from '@aws-amplify/backend';
import { z } from 'zod';
import { shop } from '../checkout/resource';

const from = process.env.ORDER_EMAIL_FROM;
const recipient = process.env.ORDER_EMAIL_TEST_TO;
const origin = process.env.CHECKOUT_RETURN_ORIGIN;

// Stripe is test-only. Never send to an arbitrary address submitted at checkout.
export const mailEnabled = !!(from && recipient && shop && origin &&
  process.env.STRIPE_ORDERS_ENABLED === 'true');
if (mailEnabled && (!z.string().email().safeParse(from).success ||
    !z.string().email().safeParse(recipient).success ||
    !origin || new URL(origin).origin !== origin ||
    !(origin.startsWith('https://') || new URL(origin).hostname === 'localhost'))) {
  throw new Error('Invalid order email settings');
}

export const orderMail = defineFunction({
  name: 'order-mail',
  runtime: 22,
  timeoutSeconds: 20,
  environment: mailEnabled && shop && from && recipient && origin ? {
    ORDER_EMAIL_FROM: from, ORDER_EMAIL_TEST_TO: recipient,
    CHECKOUT_RETURN_ORIGIN: origin, BRAND_NAME: shop.brandName,
  } : {},
});
