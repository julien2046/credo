import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BatchGetItemCommand,
  ConditionalCheckFailedException,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  UpdateItemCommand,
  type AttributeValue,
} from '@aws-sdk/client-dynamodb';
import { orderRepository } from '../orders/repository';
import { handler } from './handler';

process.env.ORDERS_TABLE = 'TestOrders';
process.env.ORDERS_INDEX = 'TestIndex';
const identity = { groups: ['MERCHANT'] };
const id = 'cs_test_123';
const list = { fieldName: 'listMerchantOrders', arguments: {}, identity };
const get = { fieldName: 'getMerchantOrder', arguments: { id }, identity };
const advance = { fieldName: 'updateOrderFulfillment', arguments: { id, expected: 'UNFULFILLED', target: 'PREPARING' }, identity };

test('requires merchant membership before either read, rejects invalid operations and cursors', async (t) => {
  const send = t.mock.method(DynamoDBClient.prototype, 'send', () =>
    assert.fail('unexpected database request')
  );
  for (const request of [list, get, advance]) {
    for (const caller of [
      undefined,
      null,
      { groups: null },
      { groups: ['CUSTOMER'] },
    ]) {
      await assert.rejects(
        handler({ ...request, identity: caller }),
        /FORBIDDEN/
      );
    }
  }
  await assert.rejects(
    handler({ ...get, fieldName: 'updateOrder' }),
    /INVALID_INPUT/
  );
  await assert.rejects(
    handler({ ...get, arguments: { id: '' } }),
    /INVALID_INPUT/
  );
  const invalid = Buffer.from(
    JSON.stringify({ status: { S: 'OTHER' } })
  ).toString('base64url');
  await assert.rejects(
    handler({ ...list, arguments: { nextToken: invalid } }),
    /INVALID_CURSOR/
  );
  assert.equal(send.mock.callCount(), 0);
});

test('lists only payment summaries in newest-first index order with a bounded cursor', async (t) => {
  const paidAt = '2026-11-27T18:30:00.000Z';
  const key = { id: { S: id }, status: { S: 'PAID' }, paidAt: { S: paidAt } };
  t.mock.method(DynamoDBClient.prototype, 'send', async (cmd: QueryCommand | BatchGetItemCommand) => {
    if (cmd instanceof BatchGetItemCommand) {
      assert.deepEqual(cmd.input.RequestItems?.TestOrders.Keys, [{ id: key.id }]);
      return { Responses: { TestOrders: [{ id: key.id }] } };
    }
    assert.ok(cmd instanceof QueryCommand);
    assert.equal(cmd.input.TableName, 'TestOrders');
    assert.equal(cmd.input.IndexName, 'TestIndex');
    assert.equal(cmd.input.ScanIndexForward, false);
    assert.equal(cmd.input.Limit, 25);
    assert.equal(cmd.input.KeyConditionExpression, '#status = :paid');
    assert.equal(cmd.input.ExpressionAttributeValues?.[':paid'].S, 'PAID');
    if (cmd.input.ExclusiveStartKey) {
      assert.deepEqual(cmd.input.ExclusiveStartKey, key);
      return { Items: [] };
    }
    return {
      Items: [
        {
          ...key,
          totalCents: { N: '5995' },
          currency: { S: 'CAD' },
          testMode: { BOOL: true },
          email: { S: 'test@example.com' },
          shipping: { M: {} },
          stripeEventId: { S: 'evt_1' },
        },
      ],
      LastEvaluatedKey: key,
    };
  });
  const page = await handler(list);
  assert.ok(page && 'items' in page && page.nextToken);
  const { reference, ...summary } = page.items[0];
  assert.match(reference, /^[A-F0-9]{12}$/);
  assert.deepEqual(summary, {
    id,
    fulfillmentStatus: 'UNFULFILLED',
    paidAt,
    totalCents: 5995,
    testMode: true,
    currency: 'CAD',
  });
  assert.deepEqual(
    await handler({ ...list, arguments: { nextToken: page.nextToken } }),
    { items: [], nextToken: null }
  );
});

test('reads the webhook snapshot, omitting contact email and payment metadata', async (t) => {
  let item: Record<string, AttributeValue> | undefined;
  t.mock.method(
    DynamoDBClient.prototype,
    'send',
    async (cmd: PutItemCommand | GetItemCommand) => {
      if (cmd instanceof PutItemCommand) {
        item = cmd.input.Item;
        return {};
      }
      assert.ok(cmd instanceof GetItemCommand);
      assert.deepEqual(cmd.input.Key, { id: { S: id } });
      assert.equal(cmd.input.TableName, 'TestOrders');
      return { Item: item };
    }
  );
  assert.equal(await handler(get), null);
  await orderRepository('TestOrders').insert({
    id,
    status: 'PAID',
    testMode: true,
    currency: 'CAD',
    paidAt: '2026-11-27T18:30:00.000Z',
    subtotalCents: 5000,
    deliveryCents: 995,
    totalCents: 5995,
    paymentIntentId: 'pi_demo',
    stripeEventId: 'evt_test',
    quoteId: 'quote',
    receiptToken: undefined,
    email: 'test@example.org',
    lines: [{ productId: 'p1', name: 'Lampe', quantity: 2, unitCents: 2500 }],
    shipping: {
      name: 'Test',
      address: {
        line1: '10 rue Test',
        line2: 'Apt 1',
        city: 'Montréal',
        postal_code: 'H2X1Y4',
        state: 'QC',
        country: 'CA',
      },
    },
  });
  assert.deepEqual(await handler(get), {
    id,
    fulfillment: { fulfillmentStatus: 'UNFULFILLED', preparingAt: undefined,
      shippedAt: undefined, deliveredAt: undefined, cancelledAt: undefined, carrier: undefined, trackingNumber: undefined },
    currency: 'CAD',
    subtotalCents: 5000,
    deliveryCents: 995,
    totalCents: 5995,
    lines: [{ name: 'Lampe', quantity: 2, unitCents: 2500 }],
    shipping: {
      name: 'Test',
      line1: '10 rue Test',
      line2: 'Apt 1',
      city: 'Montréal',
      postalCode: 'H2X1Y4',
      province: 'QC',
      country: 'CA',
    },
  });
  item = { ...item, status: { S: 'PENDING' } };
  assert.equal(await handler(get), null);
});

test('only allows forwards fulfillment on a paid order, with tracking at shipment', async t => {
  const send = t.mock.method(DynamoDBClient.prototype, 'send', async (cmd: UpdateItemCommand) => {
    assert.ok(cmd instanceof UpdateItemCommand);
    const request = cmd.input;
    const values = request.ExpressionAttributeValues;
    assert.equal(request.TableName, 'TestOrders');
    assert.equal(values?.[':paid'].S, 'PAID');
    assert.match(request.ConditionExpression ?? '', /#payment = :paid AND .*fulfillmentStatus = :expected/);
    assert.equal(request.ExpressionAttributeNames?.['#payment'], 'status');
    assert.ok(!request.UpdateExpression?.includes('#payment'));
    assert.equal(request.ConditionExpression?.includes('attribute_not_exists'), values?.[':expected'].S === 'UNFULFILLED');
    if (values?.[':target'].S === 'SHIPPED') {
      assert.equal(values[':carrier'].S, 'Postes Canada');
      assert.equal(values[':number'].S, 'ABC-123');
    }
    return { Attributes: { fulfillmentStatus: values?.[':target'] } };
  });
  const transition = (expected: string, target: string, extra = {}) =>
    handler({ ...advance, arguments: { id, expected, target, ...extra } });
  for (const [from, to] of [['UNFULFILLED','SHIPPED'], ['PREPARING','DELIVERED'],
    ['CANCELLED','PREPARING'], ['DELIVERED','SHIPPED'], ['SHIPPED','CANCELLED']]) {
    await assert.rejects(transition(from, to), /INVALID_TRANSITION/);
  }
  await assert.rejects(transition('PREPARING','SHIPPED'), /INVALID_TRACKING/);
  await assert.rejects(transition('PREPARING','SHIPPED', { carrier: 'A', trackingNumber: ' ' }), /INVALID_INPUT/);
  await assert.rejects(transition('SHIPPED','DELIVERED', { status: 'REFUNDED' }), /INVALID_INPUT/);
  assert.equal(send.mock.callCount(), 0);
  await handler(advance);
  await transition('PREPARING','SHIPPED', { carrier: ' Postes Canada ', trackingNumber: 'ABC-123' });
  await transition('SHIPPED','DELIVERED');
  await transition('UNFULFILLED','CANCELLED');
  await transition('PREPARING','CANCELLED');
  assert.equal(send.mock.callCount(), 5);
  send.mock.mockImplementationOnce(async () => {
    throw new ConditionalCheckFailedException({ message: 'conflict', $metadata: {} });
  });
  await assert.rejects(handler(advance), /ORDER_CHANGED/);
});
