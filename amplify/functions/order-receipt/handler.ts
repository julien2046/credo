import { timingSafeEqual } from 'node:crypto';
import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';
import { z } from 'zod';
import { fulfillment, fulfillmentProjection, orderReference } from '../orders/fulfillment';

const db = new DynamoDBClient({});
const request = z.object({
  id: z.string().max(255).regex(/^cs_test_[a-zA-Z0-9_]+$/),
  token: z.string().uuid(),
}).strict();

// A Stripe redirect alone proves neither payment nor possession of the tracking link.
export async function handler(event: { arguments: unknown }) {
  const input = request.safeParse(event.arguments);
  if (!input.success) return null;
  const { id, token } = input.data;
  const { Item } = await db.send(new GetItemCommand({
    TableName: process.env.ORDERS_TABLE,
    Key: { id: { S: id } },
    ConsistentRead: true,
    ProjectionExpression: '#payment, receiptToken, paidAt, totalCents, #currency, testMode, ' + fulfillmentProjection,
    ExpressionAttributeNames: { '#payment': 'status', '#currency': 'currency' },
  }));
  const expected = Item?.receiptToken?.S;
  if (!Item || Item.status?.S !== 'PAID' || !Item.testMode?.BOOL ||
      !expected || Buffer.byteLength(expected) !== Buffer.byteLength(token) ||
      !timingSafeEqual(Buffer.from(expected), Buffer.from(token))) return null;

  return {
    reference: orderReference(id),
    paidAt: Item.paidAt.S,
    totalCents: Number(Item.totalCents.N),
    currency: Item.currency.S,
    testMode: Item.testMode.BOOL,
    fulfillment: fulfillment(Item),
  };
}
