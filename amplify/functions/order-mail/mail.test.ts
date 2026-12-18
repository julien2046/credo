import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { handler, notification } from './handler';

const item = {
  id: { S: 'cs_test_one' }, status: { S: 'PAID' }, testMode: { BOOL: true },
  email: { S: 'test@example.com' }, receiptToken: { S: 'token' },
  totalCents: { N: '5995' }, fulfillmentStatus: { S: 'UNFULFILLED' },
};
const insert = { eventName: 'INSERT', dynamodb: { NewImage: item } };
const modify = (from: string, to: string) => ({
  eventName: 'MODIFY', dynamodb: {
    OldImage: { ...item, fulfillmentStatus: { S: from } },
    NewImage: { ...item, fulfillmentStatus: { S: to },
      carrier: { S: 'Postes Canada' }, trackingNumber: { S: 'ABC-123' } },
  },
});
process.env.BRAND_NAME = 'Atelier';
process.env.CHECKOUT_RETURN_ORIGIN = 'https://example.org';
process.env.ORDERS_TABLE = 'TestOrders';
process.env.ORDER_EMAIL_FROM = 'store@example.org';

test('only announces meaningful changes and provides a private customer link', () => {
  assert.match(notification(insert)?.subject ?? '', /Atelier · Commande confirmée/);
  assert.match(notification(insert)?.message ?? '', /https:\/\/example.org\/checkout\/retour\?session_id=cs_test_one#token=token/);
  assert.equal(notification(modify('UNFULFILLED','PREPARING')), null);
  assert.equal(notification(modify('SHIPPED','SHIPPED')), null);
  assert.match(notification(modify('PREPARING','SHIPPED'))?.message ?? '', /Postes Canada\nNuméro de suivi : ABC-123/);
  assert.match(notification(modify('SHIPPED','DELIVERED'))?.subject ?? '', /livrée/);
  assert.match(notification(modify('PREPARING','CANCELLED'))?.message ?? '', /remboursement/);
});

test('does not access SES or the order table when test email is disabled', async (t) => {
  const previous = process.env.ORDER_EMAIL_TEST_TO;
  delete process.env.ORDER_EMAIL_TEST_TO;
  t.after(() => {
    if (previous !== undefined) process.env.ORDER_EMAIL_TEST_TO = previous;
  });
  t.mock.method(DynamoDBClient.prototype, 'send', () => assert.fail('unexpected order read'));
  t.mock.method(SESv2Client.prototype, 'send', () => assert.fail('unexpected email'));
  await handler({ Records: [insert, modify('PREPARING', 'SHIPPED')] });
});

test('does not email arbitrary buyers, marks acceptance only after SES and ignores stream replays', async t => {
  const sent = new Set<string>();
  t.mock.method(DynamoDBClient.prototype, 'send', async (cmd: GetItemCommand | UpdateItemCommand) => {
    if (cmd instanceof GetItemCommand) {
      return { Item: { id: item.id, ...Object.fromEntries([...sent].map(key => [key, { S: 'sent' }])) } };
    }
    assert.ok(cmd instanceof UpdateItemCommand);
    sent.add(cmd.input.UpdateExpression?.split(' ')[1] ?? '');
    return {};
  });
  const send = t.mock.method(SESv2Client.prototype, 'send', async (cmd: SendEmailCommand) => {
    assert.deepEqual(cmd.input.Destination?.ToAddresses, ['test@example.com']);
    return {};
  });
  process.env.ORDER_EMAIL_TEST_TO = 'another@example.com';
  await handler({ Records: [insert] });
  assert.equal(send.mock.callCount(), 0);
  process.env.ORDER_EMAIL_TEST_TO = item.email.S;
  send.mock.mockImplementationOnce(async () => { throw new Error('unavailable'); });
  await assert.rejects(handler({ Records: [insert] }));
  assert.equal(sent.size, 0);
  const shipment = modify('PREPARING', 'SHIPPED');
  const delivered = modify('SHIPPED', 'DELIVERED');
  await handler({ Records: [
    insert, insert, modify('UNFULFILLED', 'PREPARING'),
    shipment, shipment, delivered, delivered,
  ] });
  // One failed attempt, then three accepted messages, without replay duplicates.
  assert.equal(send.mock.callCount(), 4);
  assert.deepEqual([...sent], ['mailSent_UNFULFILLED', 'mailSent_SHIPPED', 'mailSent_DELIVERED']);
});
