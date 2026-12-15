import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { storage } from './storage/resource';
import { checkout } from './functions/checkout/resource';
import { stripeWebhook } from './functions/orders/resource';
import { merchantOrders, paidOrdersIndex } from './functions/merchant-orders/resource';
import { orderReceipt } from './functions/order-receipt/resource';
import { mailEnabled, orderMail } from './functions/order-mail/resource';
import { StartingPosition } from 'aws-cdk-lib/aws-lambda';
import { DynamoEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { AttributeType, BillingMode, ProjectionType, StreamViewType, Table } from 'aws-cdk-lib/aws-dynamodb';

/**
 * @see https://docs.amplify.aws/react/build-a-backend/ to add storage, functions, and more
 */
const backend = defineBackend({
  auth,
  data,
  storage,
  checkout,
  stripeWebhook,
  merchantOrders,
  orderReceipt,
  orderMail,
});

const products = backend.data.resources.tables.Product;
products.grant(backend.checkout.resources.lambda, 'dynamodb:BatchGetItem');
backend.checkout.addEnvironment('PRODUCT_TABLE', products.tableName);

// The signed webhook creates orders. No browser has direct table access.
const scope = backend.stripeWebhook.stack;
const orders = new Table(scope, 'PaidOrders', {
  partitionKey: { name: 'id', type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  stream: StreamViewType.NEW_AND_OLD_IMAGES,
});
if (mailEnabled) {
  const worker = backend.orderMail.resources.lambda;
  backend.orderMail.addEnvironment('ORDERS_TABLE', orders.tableName);
  orders.grant(worker, 'dynamodb:GetItem', 'dynamodb:UpdateItem');
  worker.addEventSource(new DynamoEventSource(orders, {
    startingPosition: StartingPosition.LATEST, batchSize: 1, retryAttempts: 3,
  }));
  worker.addToRolePolicy(new PolicyStatement({
    actions: ['ses:SendEmail'],
    resources: [scope.formatArn({ service: 'ses', resource: 'identity', resourceName: '*' })],
    conditions: {
      StringEquals: { 'ses:FromAddress': process.env.ORDER_EMAIL_FROM },
      'ForAllValues:StringEquals': { 'ses:Recipients': process.env.ORDER_EMAIL_TEST_TO },
    },
  }));
}
// Use fields already present on paid orders. The index never contains addresses.
orders.addGlobalSecondaryIndex({
  indexName: paidOrdersIndex,
  partitionKey: { name: 'status', type: AttributeType.STRING },
  sortKey: { name: 'paidAt', type: AttributeType.STRING },
  projectionType: ProjectionType.INCLUDE,
  nonKeyAttributes: ['currency', 'totalCents', 'testMode'],
});
orders.grant(
  backend.merchantOrders.resources.lambda,
  'dynamodb:Query',
  'dynamodb:GetItem',
  'dynamodb:BatchGetItem',
  'dynamodb:UpdateItem'
);
orders.grant(backend.orderReceipt.resources.lambda, 'dynamodb:GetItem');
backend.orderReceipt.addEnvironment('ORDERS_TABLE', orders.tableName);
backend.merchantOrders.addEnvironment('ORDERS_TABLE', orders.tableName);
backend.merchantOrders.addEnvironment('ORDERS_INDEX', paidOrdersIndex);
orders.grant(
  backend.stripeWebhook.resources.lambda,
  'dynamodb:GetItem',
  'dynamodb:PutItem'
);
backend.stripeWebhook.addEnvironment('ORDERS_TABLE', orders.tableName);
// Use the root deployment identity, not CLIENT_ID (which is shared by staging/prod).
backend.checkout.addEnvironment('CHECKOUT_SCOPE', backend.stack.stackId);
backend.stripeWebhook.addEnvironment('CHECKOUT_SCOPE', backend.stack.stackId);

const api = new HttpApi(scope, 'StripeEvents');
const path = '/api/stripe/webhook';
api.addRoutes({
  path,
  methods: [HttpMethod.POST],
  integration: new HttpLambdaIntegration(
    'StripeWebhook',
    backend.stripeWebhook.resources.lambda
  ),
});
backend.addOutput({
  custom: {
    stripeWebhookUrl: api.apiEndpoint + path,
    ordersTableName: orders.tableName,
  },
});
