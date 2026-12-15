import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';
import { handler } from './handler';

test('requires both receipt values, only confirms a saved paid order, and never exposes personal data', async t => {
  const id = 'cs_test_one';
  const token = randomUUID();
  const request = { arguments: { id, token } };
  let status = 'PENDING';
  const send = t.mock.method(DynamoDBClient.prototype, 'send', async (cmd: GetItemCommand) => {
    assert.ok(cmd instanceof GetItemCommand);
    assert.ok(cmd.input.ConsistentRead);
    assert.deepEqual(cmd.input.Key, { id: { S: id } });
    assert.doesNotMatch(cmd.input.ProjectionExpression ?? '', /email|shipping|paymentIntentId|lines/);
    return { Item: {
      receiptToken: { S: token }, id: { S: id }, status: { S: status },
      paidAt: { S: '2026-11-27T18:30:00.000Z' }, currency: { S: 'CAD' },
      totalCents: { N: '5995' }, testMode: { BOOL: true },
      email: { S: 'private@example.org' }, shipping: { M: {} },
      fulfillmentStatus: { S: 'SHIPPED' }, carrier: { S: 'Postes Canada' }, trackingNumber: { S: '123456' },
    } };
  });
  assert.equal(await handler({ arguments: { id } }), null);
  assert.equal(send.mock.callCount(), 0);
  assert.equal(await handler(request), null);
  status = 'PAID';
  assert.equal(await handler({ arguments: { id, token: randomUUID() } }), null);
  const receipt = await handler(request);
  assert.ok(receipt);
  assert.match(receipt.reference, /^[A-F0-9]{12}$/);
  assert.equal(receipt.fulfillment.trackingNumber, '123456');
  assert.equal(receipt.totalCents, 5995);
  assert.deepEqual(Object.keys(receipt).sort(), ['currency','fulfillment','paidAt','reference','testMode','totalCents']);
});
