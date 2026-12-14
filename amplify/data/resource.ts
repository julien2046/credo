import { type ClientSchema, a, defineData } from '@aws-amplify/backend';
import { checkout } from '../functions/checkout/resource';
import { merchantOrders } from '../functions/merchant-orders/resource';
import { MERCHANT_GROUP } from '@credo/shared';

const schema = a.schema({
  OrderSummary: a.customType({
    id: a.id().required(),
    reference: a.string().required(),
    paidAt: a.datetime().required(),
    currency: a.string().required(),
    totalCents: a.integer().required(),
    testMode: a.boolean().required(),
  }),
  OrderPage: a.customType({
    items: a.ref('OrderSummary').required().array().required(),
    nextToken: a.string(),
  }),
  OrderLine: a.customType({
    name: a.string().required(),
    quantity: a.integer().required(),
    unitCents: a.integer().required(),
  }),
  ShippingAddress: a.customType({
    name: a.string().required(),
    line1: a.string().required(),
    line2: a.string(),
    city: a.string().required(),
    postalCode: a.string().required(),
    province: a.string().required(),
    country: a.string().required(),
  }),
  OrderDetails: a.customType({
    id: a.id().required(),
    lines: a.ref('OrderLine').required().array().required(),
    shipping: a.ref('ShippingAddress').required(),
    subtotalCents: a.integer().required(),
    deliveryCents: a.integer().required(),
    totalCents: a.integer().required(),
    currency: a.string().required(),
  }),
  listMerchantOrders: a.query()
    .arguments({ nextToken: a.string() })
    .returns(a.ref('OrderPage'))
    .authorization((allow) => [allow.group(MERCHANT_GROUP)])
    .handler(a.handler.function(merchantOrders)),
  getMerchantOrder: a.query()
    .arguments({ id: a.id().required() })
    .returns(a.ref('OrderDetails'))
    .authorization((allow) => [allow.group(MERCHANT_GROUP)])
    .handler(a.handler.function(merchantOrders)),

  CheckoutQuote: a.customType({
    quoteId: a.string().required(),
    subtotalCents: a.integer().required(),
    deliveryCents: a.integer().required(),
    totalCents: a.integer().required(),
    paymentEnabled: a.boolean().required(),
  }),
  quoteCheckout: a.query()
    .arguments({ cart: a.string().required(), postalCode: a.string().required() })
    .returns(a.ref('CheckoutQuote'))
    .authorization((allow) => [allow.publicApiKey()])
    .handler(a.handler.function(checkout)),
  startTestCheckout: a.mutation()
    .arguments({
      cart: a.string().required(), delivery: a.string().required(),
      quoteId: a.string().required(), attemptId: a.string().required(),
    })
    .returns(a.string())
    .authorization((allow) => [allow.publicApiKey()])
    .handler(a.handler.function(checkout)),

  Organization: a
    .model({
      name: a.string().required(),
      slug: a.string().required(),
      categories: a.hasMany('Category', 'organizationId'),
      products: a.hasMany('Product', 'organizationId'),
    })
    .authorization((allow) => [allow.group(MERCHANT_GROUP)]),

  Category: a
    .model({
      name: a.string().required(),
      slug: a.string().required(),
      description: a.string(),
      organizationId: a.id().required(),
      organization: a.belongsTo('Organization', 'organizationId'),
      products: a.hasMany('Product', 'categoryId'),
    })
    .authorization((allow) => [allow.group(MERCHANT_GROUP)]),

  Product: a
    .model({
      name: a.string().required(),
      slug: a.string(),
      description: a.string(),
      price: a.float().required(),
      currency: a.string().default('EUR'),
      imageUrl: a.string(),
      inStock: a.boolean().default(true),
      published: a.boolean().default(false),
      organizationId: a.id().required(),
      organization: a.belongsTo('Organization', 'organizationId'),
      categoryId: a.id(),
      category: a.belongsTo('Category', 'categoryId'),
    })
    .authorization((allow) => [allow.group(MERCHANT_GROUP)]),

  PublicCategory: a.customType({
    id: a.id().required(),
    name: a.string().required(),
    slug: a.string().required(),
    description: a.string(),
    organizationId: a.id().required(),
  }),

  PublicProduct: a.customType({
    id: a.id().required(),
    name: a.string().required(),
    slug: a.string().required(),
    description: a.string(),
    price: a.float().required(),
    currency: a.string(),
    imageUrl: a.string(),
    inStock: a.boolean(),
    organizationId: a.id().required(),
    categoryId: a.id(),
  }),

  PublicCategoryPage: a.customType({
    items: a.ref('PublicCategory').array().required(),
    nextToken: a.string(),
  }),

  PublicProductPage: a.customType({
    items: a.ref('PublicProduct').array().required(),
    nextToken: a.string(),
  }),

  listPublicCategoryPage: a
    .query()
    .arguments({ nextToken: a.string() })
    .returns(a.ref('PublicCategoryPage'))
    .authorization((allow) => [allow.publicApiKey()])
    .handler(
      a.handler.custom({
        dataSource: a.ref('Category'),
        entry: './list-public-categories.js',
      })
    ),

  listPublicProductPage: a
    .query()
    .arguments({ nextToken: a.string() })
    .returns(a.ref('PublicProductPage'))
    .authorization((allow) => [allow.publicApiKey()])
    .handler(
      a.handler.custom({
        dataSource: a.ref('Product'),
        entry: './list-public-products.js',
      })
    ),

  listPublicCategories: a
    .query()
    .returns(a.ref('PublicCategory').array())
    .authorization((allow) => [allow.publicApiKey()])
    .handler(
      a.handler.custom({
        dataSource: a.ref('Category'),
        entry: './list-public-categories.js',
      })
    ),

  listPublicProducts: a
    .query()
    .returns(a.ref('PublicProduct').array())
    .authorization((allow) => [allow.publicApiKey()])
    .handler(
      a.handler.custom({
        dataSource: a.ref('Product'),
        entry: './list-public-products.js',
      })
    ),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
    apiKeyAuthorizationMode: {
      expiresInDays: 365,
    },
  },
});
