import {
  BatchGetItemCommand,
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
  type AttributeValue,
} from '@aws-sdk/client-dynamodb';
import { MERCHANT_GROUP } from '@credo/shared';
import { z } from 'zod';
import { fulfillment, fulfillmentProjection, orderReference } from '../orders/fulfillment';
import { updateFulfillment } from './update-fulfillment';

const db = new DynamoDBClient({});
const orderId = z.string().min(1).max(255);
const cursor = z
  .object({
    id: z.object({ S: orderId }),
    paidAt: z.object({ S: z.string().datetime() }),
    status: z.object({ S: z.literal('PAID') }),
  })
  .strict();

function readCursor(token: string | null | undefined) {
  if (token == null) return undefined;
  if (token.length > 1024) throw new Error('INVALID_CURSOR');
  try {
    return cursor.parse(JSON.parse(Buffer.from(token, 'base64url').toString()));
  } catch {
    throw new Error('INVALID_CURSOR');
  }
}

type Item = Record<string, AttributeValue>;

function summary(item: Item) {
  const id = orderId.parse(item.id.S);
  return {
    id,
    reference: orderReference(id),
    paidAt: item.paidAt.S,
    currency: item.currency.S,
    totalCents: Number(item.totalCents.N),
    testMode: item.testMode.BOOL,
  };
}

async function listOrders(table: string, index: string, token?: string | null) {
  const { Items, LastEvaluatedKey } = await db.send(
    new QueryCommand({
      TableName: table,
      IndexName: index,
      KeyConditionExpression: '#status = :paid',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':paid': { S: 'PAID' } },
      ScanIndexForward: false,
      Limit: 25,
      ExclusiveStartKey: readCursor(token),
    })
  );
  // Keep the deployed GSI intact. Read only the current state for this page.
  const summaries = (Items ?? []).map(summary);
  const states = new Map<string, Item>();
  if (summaries.length) {
    const result = await db.send(new BatchGetItemCommand({
      RequestItems: { [table]: {
        Keys: summaries.map(({ id }) => ({ id: { S: id } })),
        ProjectionExpression: 'id, fulfillmentStatus',
        ConsistentRead: true,
      } },
    }));
    if (result.UnprocessedKeys?.[table]?.Keys?.length) throw new Error('ORDERS_BUSY');
    for (const item of result.Responses?.[table] ?? []) {
      if (item.id?.S) states.set(item.id.S, item);
    }
  }
  return {
    items: summaries.flatMap(order => {
      const item = states.get(order.id);
      return item ? [{ ...order, fulfillmentStatus: fulfillment(item).fulfillmentStatus }] : [];
    }),
    nextToken: LastEvaluatedKey
      ? Buffer.from(JSON.stringify(LastEvaluatedKey)).toString('base64url')
      : null,
  };
}

async function getOrder(table: string, id: string) {
  const { Item: item } = await db.send(
    new GetItemCommand({
      TableName: table,
      Key: { id: { S: id } },
      ConsistentRead: true,
      ProjectionExpression:
        'id, #status, #currency, subtotalCents, deliveryCents, totalCents, #lines, #shipping, ' + fulfillmentProjection,
      ExpressionAttributeNames: {
        '#status': 'status',
        '#currency': 'currency',
        '#lines': 'lines',
        '#shipping': 'shipping',
      },
    })
  );
  if (!item || item.status?.S !== 'PAID') return null;
  const address = item.shipping.M;
  if (!address || !item.lines.L?.length) throw new Error('INCOMPLETE_ORDER');
  return {
    id: item.id.S,
    fulfillment: fulfillment(item),
    currency: item.currency.S,
    subtotalCents: Number(item.subtotalCents.N),
    deliveryCents: Number(item.deliveryCents.N),
    totalCents: Number(item.totalCents.N),
    lines: item.lines.L.map(({ M }) => ({
      name: M?.name.S,
      quantity: Number(M?.quantity.N),
      unitCents: Number(M?.unitCents.N),
    })),
    shipping: {
      name: address.name.S,
      line1: address.line1.S,
      line2: address.line2?.S,
      city: address.city.S,
      province: address.province.S,
      postalCode: address.postalCode.S,
      country: address.country.S,
    },
  };
}

type OrderRequest = {
  fieldName: string;
  identity?: { groups?: string[] | null } | null;
  arguments: { id?: string; nextToken?: string | null; expected?: string; target?: string; carrier?: string; trackingNumber?: string };
};

export async function handler({
  identity,
  fieldName,
  arguments: args,
}: OrderRequest) {
  const groups = identity?.groups;
  if (!Array.isArray(groups) || !groups.includes(MERCHANT_GROUP))
    throw new Error('FORBIDDEN');

  const { ORDERS_TABLE: table, ORDERS_INDEX: index } = process.env;
  if (!table || !index) throw new Error('ORDERS_UNAVAILABLE');
  if (fieldName === 'updateOrderFulfillment') return updateFulfillment(db, table, args);
  if (fieldName === 'listMerchantOrders')
    return listOrders(table, index, args.nextToken);
  if (fieldName === 'getMerchantOrder') {
    const id = orderId.safeParse(args.id);
    if (id.success) return getOrder(table, id.data);
  }
  throw new Error('INVALID_INPUT');
}
