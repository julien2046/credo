import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { formatPrice } from '@credo/shared';
import { fulfillment, orderReference, type OrderItem } from '../orders/fulfillment';

const db = new DynamoDBClient({});
const ses = new SESv2Client({ maxAttempts: 1 });
type Change = {
  eventName: string;
  dynamodb?: { NewImage?: OrderItem; OldImage?: OrderItem };
};

export function notification(change: Change) {
  const item = change.dynamodb?.NewImage;
  if (!item || !item.testMode?.BOOL || item.status?.S !== 'PAID') return null;
  const state = fulfillment(item);
  const stage = state.fulfillmentStatus;
  if (change.eventName === 'MODIFY') {
    const previous = change.dynamodb?.OldImage;
    if (!previous || fulfillment(previous).fulfillmentStatus === stage) return null;
  } else if (change.eventName !== 'INSERT') return null;
  if (stage === 'PREPARING') return null;
  const title = {
    UNFULFILLED: 'Commande confirmée',
    SHIPPED: 'Commande expédiée',
    DELIVERED: 'Commande livrée',
    CANCELLED: 'Préparation annulée',
  }[stage];
  const id = item.id.S;
  const recipient = item.email.S;
  if (!id || !recipient) return null;
  const reference = orderReference(id);
  const token = item.receiptToken?.S;
  const message = [
    title + ' #' + reference,
    'Montant payé : ' + formatPrice(Number(item.totalCents.N) / 100, 'CAD'),
    stage === 'SHIPPED' && 'Transporteur : ' + state.carrier + '\nNuméro de suivi : ' + state.trackingNumber,
    stage === 'CANCELLED' && 'Cette annulation ne constitue pas une confirmation de remboursement.',
    token && 'Suivre ma commande : ' + process.env.CHECKOUT_RETURN_ORIGIN +
      '/checkout/retour?session_id=' + encodeURIComponent(id) + '#token=' + encodeURIComponent(token),
    'Commande de test, aucun débit réel.',
  ].filter(Boolean).join('\n\n');
  return { id, recipient, subject: '[Test] ' + process.env.BRAND_NAME + ' · ' + title + ' #' + reference,
    message, marker: 'mailSent_' + stage };
}

export async function handler(event: { Records: Change[] }) {
  const { ORDERS_TABLE: table, ORDER_EMAIL_FROM: from, ORDER_EMAIL_TEST_TO: allowed } = process.env;
  if (!table || !from || !allowed) return;
  for (const record of event.Records) {
    const mail = notification(record);
    if (!mail || mail.recipient !== allowed) continue;
    // Stream delivery is ordered per order ID. Ignore replays of accepted messages.
    const key = { TableName: table, Key: { id: { S: mail.id } } };
    const { Item } = await db.send(new GetItemCommand({
      ...key, ProjectionExpression: 'id, ' + mail.marker, ConsistentRead: true,
    }));
    if (!Item || Item[mail.marker]) continue;
    await ses.send(new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: [mail.recipient] },
      Content: { Simple: {
        Subject: { Data: mail.subject, Charset: 'UTF-8' },
        Body: { Text: { Data: mail.message, Charset: 'UTF-8' } },
      } },
    }));
    await db.send(new UpdateItemCommand({
      ...key, ConditionExpression: 'attribute_exists(id)',
      UpdateExpression: 'SET ' + mail.marker + ' = :now',
      ExpressionAttributeValues: { ':now': { S: new Date().toISOString() } },
    }));
  }
}
