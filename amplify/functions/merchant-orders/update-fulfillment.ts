import {
  ConditionalCheckFailedException,
  UpdateItemCommand,
  type DynamoDBClient,
} from '@aws-sdk/client-dynamodb';
import { carrierPattern, fulfillmentStatuses, nextFulfillment, trackingPattern } from '@credo/shared';
import { z } from 'zod';
import { fulfillment } from '../orders/fulfillment';

const update = z.object({
  id: z.string().min(1).max(255),
  expected: z.enum(fulfillmentStatuses),
  target: z.enum(['PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
  carrier: z.string().trim().regex(carrierPattern).nullish(),
  trackingNumber: z.string().trim().regex(trackingPattern).nullish(),
}).strict();

const timestamp = {
  PREPARING: 'preparingAt',
  SHIPPED: 'shippedAt',
  DELIVERED: 'deliveredAt',
  CANCELLED: 'cancelledAt',
};

export async function updateFulfillment(db: DynamoDBClient, table: string, input: unknown) {
  const parsed = update.safeParse(input);
  if (!parsed.success) throw new Error('INVALID_INPUT');
  const { id, expected, target, carrier, trackingNumber } = parsed.data;
  if (!nextFulfillment[expected].includes(target)) throw new Error('INVALID_TRANSITION');
  if (target === 'SHIPPED' ? !carrier || !trackingNumber : carrier || trackingNumber)
    throw new Error('INVALID_TRACKING');

  // Compare and set on the paid order itself: two operators cannot both advance it.
  const current = expected === 'UNFULFILLED'
    ? '(attribute_not_exists(fulfillmentStatus) OR fulfillmentStatus = :expected)'
    : 'fulfillmentStatus = :expected';
  try {
    const { Attributes } = await db.send(new UpdateItemCommand({
      TableName: table,
      Key: { id: { S: id } },
      ConditionExpression: '#payment = :paid AND ' + current,
      UpdateExpression: 'SET fulfillmentStatus = :target, #time = :now' +
        (target === 'SHIPPED' ? ', carrier = :carrier, trackingNumber = :number' : ''),
      ExpressionAttributeNames: { '#payment': 'status', '#time': timestamp[target] },
      ExpressionAttributeValues: {
        ':expected': { S: expected }, ':target': { S: target }, ':paid': { S: 'PAID' },
        ':now': { S: new Date().toISOString() },
        ...(carrier && trackingNumber && { ':carrier': { S: carrier }, ':number': { S: trackingNumber } }),
      },
      ReturnValues: 'ALL_NEW',
    }));
    if (!Attributes) throw new Error('ORDER_UNAVAILABLE');
    return fulfillment(Attributes);
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) throw new Error('ORDER_CHANGED');
    throw error;
  }
}
