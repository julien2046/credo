import { defineFunction } from '@aws-amplify/backend';

export const merchantOrders = defineFunction({
  name: 'merchant-orders',
  resourceGroupName: 'data',
  runtime: 22,
});

export const paidOrdersIndex = 'OrdersByPaidAt';
