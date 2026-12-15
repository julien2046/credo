export const fulfillmentStatuses = [
  'UNFULFILLED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED',
] as const;
export type FulfillmentStatus = (typeof fulfillmentStatuses)[number];

export const carrierPattern = /^[\p{L}\p{N} .&'’()-]{1,60}$/u;
export const trackingPattern = /^[A-Za-z0-9][A-Za-z0-9 -]{0,79}$/;

export const fulfillmentLabels: Record<FulfillmentStatus, string> = {
  UNFULFILLED: 'À préparer',
  PREPARING: 'En préparation',
  SHIPPED: 'Expédiée',
  DELIVERED: 'Livrée',
  CANCELLED: 'Annulée',
};

export const nextFulfillment: Record<FulfillmentStatus, FulfillmentStatus[]> = {
  UNFULFILLED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

export type Fulfillment = {
  fulfillmentStatus: FulfillmentStatus;
  preparingAt?: string | null;
  shippedAt?: string | null;
  deliveredAt?: string | null;
  cancelledAt?: string | null;
  carrier?: string | null;
  trackingNumber?: string | null;
};
