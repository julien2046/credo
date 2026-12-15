import { defineFunction } from '@aws-amplify/backend';

export const orderReceipt = defineFunction({
  name: 'order-receipt',
  resourceGroupName: 'data',
  runtime: 22,
});
