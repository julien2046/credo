import { createHash } from 'node:crypto';
import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import { fulfillmentStatuses, type Fulfillment } from '@credo/shared';
import { z } from 'zod';

export type OrderItem = Record<string, AttributeValue>;

export function orderReference(id: string) {
  return createHash('sha256').update(id).digest('hex').slice(0, 12).toUpperCase();
}

// Paid orders recorded before fulfillment was introduced have no status yet.
export function fulfillment(item: OrderItem): Fulfillment {
  return {
    fulfillmentStatus: z.enum(fulfillmentStatuses).parse(item.fulfillmentStatus?.S ?? 'UNFULFILLED'),
    preparingAt: item.preparingAt?.S,
    shippedAt: item.shippedAt?.S,
    deliveredAt: item.deliveredAt?.S,
    cancelledAt: item.cancelledAt?.S,
    carrier: item.carrier?.S,
    trackingNumber: item.trackingNumber?.S,
  };
}

export const fulfillmentProjection =
  'fulfillmentStatus, preparingAt, shippedAt, deliveredAt, cancelledAt, carrier, trackingNumber';
