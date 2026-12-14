import { createHash } from 'node:crypto';
import {
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
  type AttributeValue,
} from '@aws-sdk/client-dynamodb';
import { MERCHANT_GROUP } from '@credo/shared';
import { z } from 'zod';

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
    reference: createHash('sha256')
      .update(id)
      .digest('hex')
      .slice(0, 12)
      .toUpperCase(),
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
  return {
    items: (Items ?? []).map(summary),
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
        'id, #status, #currency, subtotalCents, deliveryCents, totalCents, #lines, #shipping',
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
  arguments: { id?: string; nextToken?: string | null };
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
  if (fieldName === 'listMerchantOrders')
    return listOrders(table, index, args.nextToken);
  if (fieldName === 'getMerchantOrder') {
    const id = orderId.safeParse(args.id);
    if (id.success) return getOrder(table, id.data);
  }
  throw new Error('INVALID_INPUT');
}
