import { cleanup, render, screen, act, fireEvent, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clientConfigClientA } from '@credo/client-config-client-a';
import { clientATheme } from '@credo/themes-client-a';
import { vi } from 'vitest';
import App from './app';
import { HydrateFallback } from '../root';
import HomeRoute from '../routes/home';
import StorefrontDynamicRoute from '../routes/storefront-dynamic';
import ProductRoute, {
  clientLoader as productLoader,
  ErrorBoundary as ProductErrorBoundary,
  meta as productRouteMeta,
} from '../routes/product';
import CategoryRoute, {
  clientLoader as categoryLoader,
  ErrorBoundary as CategoryErrorBoundary,
} from '../routes/category';
import { getCurrentUser } from 'aws-amplify/auth';

const catalog = vi.hoisted(() => ({
  organizations: vi.fn(),
  categories: vi.fn(),
  products: vi.fn(),
  quote: vi.fn(),
  pay: vi.fn(),
}));
const fetchSession = vi.hoisted(() => vi.fn());
const orders = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), advance: vi.fn(), receipt: vi.fn() }));
const sessionWithGroups = (groups: unknown, sub = 'merchant') => ({
  tokens: { accessToken: { payload: { sub, 'cognito:groups': groups } } },
});

vi.mock('aws-amplify/data', () => ({
  generateClient: () => ({
    mutations: { startTestCheckout: catalog.pay, updateOrderFulfillment: orders.advance },
    queries: {
      getOrderReceipt: orders.receipt,
      listMerchantOrders: orders.list,
      getMerchantOrder: orders.get,
      listPublicCategoryPage: catalog.categories,
      listPublicProductPage: catalog.products,
      quoteCheckout: catalog.quote,
    },
    models: {
      Organization: {
        list: catalog.organizations,
        create: vi.fn().mockResolvedValue({ data: {}, errors: undefined }),
      },
      Category: {
        list: vi.fn().mockResolvedValue({ data: [], errors: undefined }),
        create: vi.fn().mockResolvedValue({ data: {}, errors: undefined }),
        update: vi.fn().mockResolvedValue({ data: {}, errors: undefined }),
        delete: vi.fn().mockResolvedValue({ data: {}, errors: undefined }),
      },
      Product: {
        list: vi.fn().mockResolvedValue({ data: [], errors: undefined }),
        create: vi.fn().mockResolvedValue({ data: {}, errors: undefined }),
        update: vi.fn().mockResolvedValue({ data: {}, errors: undefined }),
        delete: vi.fn().mockResolvedValue({ data: {}, errors: undefined }),
      },
    },
  }),
}));

vi.mock('aws-amplify/storage', () => ({
  getUrl: vi.fn().mockResolvedValue({
    url: new URL('https://assets.example.com/product.jpg'),
  }),
  uploadData: vi.fn(() => ({
    result: Promise.resolve({
      path: 'catalog/product-images/product.jpg',
    }),
  })),
}));

vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: fetchSession,
  getCurrentUser: vi.fn().mockResolvedValue({
    username: 'merchant@example.com',
    signInDetails: { loginId: 'merchant@example.com' },
  }),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
}));

function renderRoute(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <App clientConfig={clientConfigClientA} theme={clientATheme} />
        ),
        HydrateFallback,
        children: [
          { index: true, Component: HomeRoute },
          {
            path: 'p/:productSlug',
            loader: productLoader,
            Component: ProductRoute,
            ErrorBoundary: ProductErrorBoundary,
          },
          {
            path: 'c/:categorySlug',
            loader: categoryLoader,
            Component: CategoryRoute,
            ErrorBoundary: CategoryErrorBoundary,
          },
          { path: '*', Component: StorefrontDynamicRoute },
        ],
      },
    ],
    { initialEntries: [path] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  orders.advance.mockReset();
  orders.receipt.mockReset();
  orders.list.mockReset();
  orders.get.mockReset();
  fetchSession.mockReset().mockResolvedValue(sessionWithGroups(undefined));
  catalog.organizations.mockReset().mockResolvedValue({ data: [] });
  catalog.quote.mockReset().mockResolvedValue({ data: {
    subtotalCents: 5400, deliveryCents: 995, totalCents: 6395, quoteId: 'test-quote', paymentEnabled: true,
  } });
  catalog.pay.mockReset();
  catalog.categories.mockResolvedValue({
    data: {
      items: [
        { id: 'c1', name: 'Mobilier', slug: 'mobilier', organizationId: 'o1' },
      ],
      nextToken: null,
    },
  });
  catalog.products.mockResolvedValue({
    data: {
      items: [
        {
          id: 'p1',
          name: 'Chaise verte',
          slug: 'chaise-verte',
          price: 25,
          currency: 'CAD',
          categoryId: 'c1',
          inStock: true,
        },
      ],
      nextToken: null,
    },
  });
  vi.mocked(getCurrentUser).mockResolvedValue({
    username: 'merchant@example.com',
    userId: 'merchant',
  });
});

afterEach(cleanup);

describe('App', () => {
  it('validates delivery details and estimates the total without storing customer data', async () => {
    localStorage.setItem('credo:cart:v1:client-a', JSON.stringify([
      { id: 'p1', title: 'Chaise verte', slug: 'chaise-verte', price: 25, currency: 'CAD', quantity: 2 },
    ]));
    const router = renderRoute('/cart');
    fireEvent.click(await screen.findByRole('link', { name: 'Continuer vers la livraison' }));
    const estimate = await screen.findByRole('button', { name: 'Estimer les frais' });
    expect(router.state.location.pathname).toBe('/checkout');

    fireEvent.click(estimate);
    expect((await screen.findAllByText('Ce champ est requis.')).length).toBe(5);

    function fill(label: RegExp, value: string) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fill(/^Courriel/, 'client@example.com');
    fill(/^Nom complet/, 'Client Test');
    fill(/^Adresse/, '10 rue Exemple');
    fill(/^Ville/, 'Montréal');
    fill(/^Code postal/, 'M5V 3A8');
    fireEvent.click(estimate);
    expect(await screen.findByText('La livraison est limitée au Québec.')).toBeTruthy();
    expect(screen.queryByText('Total estimé avant taxes')).toBeNull();

    fill(/^Code postal/, 'h2x1y4');
    fireEvent.click(estimate);
    expect(await screen.findByText('Total estimé avant taxes')).toBeTruthy();
    expect(screen.getByText(/63,95/)).toBeTruthy();
    expect(catalog.quote).toHaveBeenCalledWith({
      cart: JSON.stringify([{ id: 'p1', quantity: 2 }]), postalCode: 'h2x1y4',
    }, { authMode: 'apiKey' });
    const pay = screen.getByRole('button', { name: 'Payer en mode test' });
    catalog.pay.mockResolvedValueOnce({ errors: [{ message: 'QUOTE_CHANGED' }] });
    fireEvent.click(pay);
    expect(await screen.findByText(/Le panier a changé/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Payer en mode test' })).toBeNull();
    expect(catalog.pay.mock.calls[0][0]).toMatchObject({
      quoteId: 'test-quote', cart: JSON.stringify([{ id: 'p1', quantity: 2 }]),
      delivery: expect.stringContaining('client@example.com'),
    });
    fireEvent.click(estimate);
    await screen.findByRole('button', { name: 'Payer en mode test' });
    expect(localStorage.getItem('credo:cart:v1:client-a')).not.toContain('client@example.com');
    expect(router.state.location.search).toBe('');

    fill(/^Ville/, 'Québec');
    expect(screen.queryByText('Total estimé avant taxes')).toBeNull();
  });

  it.each(['/checkout/retour', '/checkout/annule'])('never treats a return URL as a paid order: %s', async path => {
    renderRoute(path);
    expect(await screen.findByText(/Votre panier est conservé/)).toBeTruthy();
    expect(catalog.pay).not.toHaveBeenCalled();
  });

  it('rechecks the catalogue on direct visits and blocks unavailable carts', async () => {
    localStorage.setItem('credo:cart:v1:client-a', JSON.stringify([
      { id: 'withdrawn', title: 'Produit retiré', slug: 'retire', price: 25, currency: 'CAD', quantity: 1 },
    ]));
    renderRoute('/checkout');
    expect(await screen.findByText('Retirez les articles indisponibles du panier pour continuer.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Estimer les frais' })).toBeNull();
  });

  it('shows a return link when checkout has no items', async () => {
    renderRoute('/checkout');
    expect(await screen.findByText('Votre panier est vide.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Retour au panier' }).getAttribute('href')).toBe('/cart');
  });

  it('refreshes saved prices and reports withdrawn products', async () => {
    localStorage.setItem('credo:cart:v1:client-a', JSON.stringify([
      { id: 'p1', title: 'Chaise verte', slug: 'ancien', price: 10, currency: 'CAD', quantity: 2 },
      { id: 'deleted', title: 'Produit retiré', slug: 'retire', price: 100, currency: 'CAD', quantity: 1 },
    ]));
    renderRoute('/cart');
    expect(await screen.findByText(/Prix actualisé : ancien prix/)).toBeTruthy();
    expect(screen.getByText('Produit indisponible, exclu du sous-total.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Augmenter : Produit retiré' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('link', { name: 'Chaise verte' }).getAttribute('href')).toBe('/p/chaise-verte');
    await waitFor(() => expect(JSON.parse(localStorage.getItem('credo:cart:v1:client-a') ?? '[]')[0].price).toBe(25));
  });

  it('preserves the cart on a network error and permits retrying', async () => {
    localStorage.setItem('credo:cart:v1:client-a', JSON.stringify([
      { id: 'p1', title: 'Chaise verte', slug: 'chaise-verte', price: 10, currency: 'CAD', quantity: 2 },
    ]));
    catalog.products.mockRejectedValueOnce(new Error('offline'));
    renderRoute('/cart');
    expect(await screen.findByText(/Impossible de vérifier le catalogue/)).toBeTruthy();
    expect(screen.getByLabelText('Quantité : Chaise verte').textContent).toBe('2');
    expect(JSON.parse(localStorage.getItem('credo:cart:v1:client-a') ?? '[]')[0].price).toBe(10);
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser le panier' }));
    expect(await screen.findByText(/Prix actualisé : ancien prix/)).toBeTruthy();
    expect(screen.queryByText(/Impossible de vérifier le catalogue/)).toBeNull();
  });

  it('does not restore a removed line when a pending verification completes', async () => {
    localStorage.setItem('credo:cart:v1:client-a', JSON.stringify([
      { id: 'p1', title: 'Chaise verte', slug: 'chaise-verte', price: 10, currency: 'CAD', quantity: 2 },
    ]));
    let finish!: (value: unknown) => void;
    catalog.products.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    renderRoute('/cart');
    await screen.findByText('Vérification des prix et disponibilités...');
    fireEvent.click(screen.getByRole('button', { name: 'Retirer : Chaise verte' }));
    await act(async () => finish({ data: { items: [], nextToken: null } }));
    expect(screen.getByText('Votre panier est vide.')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('credo:cart:v1:client-a') ?? '[]')).toEqual([]);
  });

  it('does not offer adding an out-of-stock product', async () => {
    catalog.products.mockResolvedValue({ data: { items: [{
      id: 'p1', name: 'Chaise verte', slug: 'chaise-verte', price: 25,
      currency: 'CAD', categoryId: 'c1', inStock: false,
    }], nextToken: null } });
    renderRoute('/p/chaise-verte');
    expect((await screen.findByRole('button', { name: 'Ajouter au panier' })).hasAttribute('disabled')).toBe(true);
  });

  it('does not read another shop cart', async () => {
    localStorage.setItem('credo:cart:v1:client-b', JSON.stringify([{
      id: 'p1', title: 'Autre boutique', slug: 'autre', price: 25, currency: 'CAD', quantity: 1,
    }]));
    renderRoute('/cart');
    expect(await screen.findByText('Votre panier est vide.')).toBeTruthy();
  });

  it('adds, changes quantity, restores and removes a cart item', async () => {
    renderRoute('/p/chaise-verte');
    const add = await screen.findByRole('button', { name: 'Ajouter au panier' });
    await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
    fireEvent.click(add);
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Produit ajouté au panier.');
    fireEvent.click(screen.getByRole('link', { name: 'Panier' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Augmenter : Chaise verte' }));
    expect(screen.getByLabelText('Quantité : Chaise verte').textContent).toBe('2');
    expect(JSON.parse(localStorage.getItem('credo:cart:v1:client-a') ?? '[]')[0].quantity).toBe(2);
    cleanup();
    renderRoute('/cart');
    expect((await screen.findByLabelText('Quantité : Chaise verte')).textContent).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Diminuer : Chaise verte' }));
    expect(screen.getByLabelText('Quantité : Chaise verte').textContent).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Retirer : Chaise verte' }));
    expect(await screen.findByText('Votre panier est vide.')).toBeTruthy();
  });

  it('opens the cart from the storefront header', async () => {
    renderRoute('/');
    const cart = screen.getByRole('link', { name: 'Panier' });
    expect(cart.getAttribute('href')).toBe('/cart');
    fireEvent.click(cart);
    expect(await screen.findByRole('heading', { name: 'Panier' })).toBeTruthy();
    expect(cart.getAttribute('aria-current')).toBe('page');
  });

  it('switches between the shop and merchant navigation', async () => {
    fetchSession.mockResolvedValue(sessionWithGroups(['MERCHANT']));
    renderRoute('/');
    expect(screen.getByRole('navigation', { name: 'Boutique' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('link', { name: 'Espace marchand' }));
    expect(await screen.findByRole('navigation', { name: 'Administration' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Boutique' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Voir la boutique' }));
    expect(await screen.findByRole('heading', { name: 'La sélection' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Administration' })).toBeNull();
  });

  it('searches all public pages by product name and opens a matching product', async () => {
    const product = { id: 'p2', name: 'Étagère en chêne', slug: 'etagere-chene', currency: 'CAD', price: 42, inStock: true };
    catalog.products.mockClear().mockImplementation(async ({ nextToken }) => ({
      data: nextToken ? { items: [product], nextToken: null } : { items: [], nextToken: 'next' },
    }));
    const router = renderRoute('/promo/summer');
    fireEvent.click(await screen.findByRole('button', { name: 'Rechercher un produit' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Rechercher un produit' }));
    const field = dialog.getByRole('searchbox', { name: 'Nom du produit' });
    fireEvent.change(field, { target: { value: 'chaise' } });
    expect(await dialog.findByText('Aucun produit trouvé.')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'CHENE etag' } });
    const link = await dialog.findByRole('link', { name: /Étagère en chêne/ });
    expect(catalog.products).toHaveBeenCalledTimes(2);
    fireEvent.click(link);
    expect(await screen.findByRole('heading', { name: product.name })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/p/etagere-chene');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('preserves the search term on retry and reveals more matches without reloading the catalogue', async () => {
    const items = Array.from({ length: 21 }, (_, i) => ({
      id: 'p' + i, name: 'Table ' + i, slug: 'table-' + i, currency: 'CAD', price: i + 1, inStock: true,
    }));
    catalog.products.mockClear().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ data: { items, nextToken: null } });
    renderRoute('/promo/summer');
    fireEvent.click(await screen.findByRole('button', { name: 'Rechercher un produit' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: 'table' } });
    fireEvent.click(await dialog.findByRole('button', { name: 'Réessayer' }));
    expect(await dialog.findByText('21 produits')).toBeTruthy();
    expect(dialog.getAllByRole('link')).toHaveLength(20);
    fireEvent.click(dialog.getByRole('button', { name: 'Afficher plus de résultats' }));
    expect(dialog.getAllByRole('link')).toHaveLength(21);
    expect(catalog.products).toHaveBeenCalledTimes(2);
    fireEvent.click(dialog.getByRole('button', { name: 'Fermer la recherche' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('navigates to an actual category from the shop menu', async () => {
    renderRoute('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Catégories' }));
    const category = await screen.findByRole('menuitem', { name: 'Mobilier' });
    expect(category.getAttribute('href')).toBe('/c/mobilier');
    fireEvent.click(category);
    expect(await screen.findByRole('heading', { name: 'Mobilier' })).toBeTruthy();
  });

  it('builds route metadata from React Router loaderData', () => {
    const meta = productRouteMeta({
      loaderData: { id: 'p1', slug: 'chaise', title: 'Chaise SEO', summary: 'Description SEO',
        categorySlug: null, imageUrl: null, price: 20, currency: 'CAD', inStock: true },
      params: { productSlug: 'chaise' },
      matches: [],
      location: { pathname: '/p/chaise', search: '', hash: '', state: null, key: 'test' },
    });
    expect(meta).toContainEqual({ title: 'Chaise SEO | Credo Atelier' });
    expect(meta).toContainEqual({ name: 'description', content: 'Description SEO' });
  });

  it('should render public home route', async () => {
    renderRoute('/');

    await screen.findByRole('heading', {
      name: 'La sélection',
    });

    expect((await screen.findByRole('link', { name: /Chaise verte/ })).getAttribute('href')).toBe('/p/chaise-verte');
  });

  it('opens the products admin for a member of the MERCHANT group', async () => {
    fetchSession.mockResolvedValue(sessionWithGroups(['OTHER', 'MERCHANT']));
    renderRoute('/admin/products');

    await screen.findByRole('heading', {
      name: 'Produits',
    });

    expect(
      await screen.findByRole('button', { name: 'Ajouter un produit' })
    ).toBeTruthy();
  });

  it.each(['/admin', '/admin/orders', '/admin/products', '/admin/categories', '/admin/promos', '/admin/newsletters', '/admin/unknown'])(
    'denies a signed-in account without a group at %s before loading merchant data', async path => {
      renderRoute(path);
      expect(await screen.findByRole('heading', { name: 'Accès réservé aux marchands' })).toBeTruthy();
      expect(screen.queryByRole('navigation', { name: 'Administration' })).toBeNull();
      expect(catalog.organizations).not.toHaveBeenCalled();
      expect(orders.list).not.toHaveBeenCalled();
      expect(orders.get).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('link', { name: 'Voir la boutique' }));
      expect(await screen.findByRole('heading', { name: 'La sélection' })).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Espace marchand' })).toBeNull();
    }
  );

  it.each([
    sessionWithGroups(['MERCHANT_HELPER']),
    sessionWithGroups('MERCHANT'),
    sessionWithGroups(['MERCHANT'], 'another-user'),
    {},
  ])('does not grant access from unrelated or malformed claims', async session => {
    fetchSession.mockResolvedValue(session);
    renderRoute('/admin/products');
    expect(await screen.findByRole('heading', { name: 'Accès réservé aux marchands' })).toBeTruthy();
    expect(catalog.organizations).not.toHaveBeenCalled();
  });

  it('keeps the backoffice closed if the session cannot be read and allows signing out', async () => {
    fetchSession.mockRejectedValue(new Error('Session unavailable'));
    renderRoute('/admin');
    expect(await screen.findByRole('heading', { name: 'Accès réservé aux marchands' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Déconnexion' }));
    expect(await screen.findByRole('heading', { name: 'Connexion par SMS' })).toBeTruthy();
  });

  it('loads a product directly, then a category through navigation', async () => {
    const router = renderRoute('/p/chaise-verte');
    expect(
      await screen.findByRole('heading', { name: 'Chaise verte' })
    ).toBeTruthy();
    expect(catalog.products).toHaveBeenCalledWith(
      { nextToken: null },
      { authMode: 'apiKey' }
    );
    await act(() => router.navigate('/c/mobilier'));
    expect(
      await screen.findByRole('heading', { name: 'Mobilier' })
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Voir le produit : Chaise verte' }).getAttribute('href')
    ).toBe('/p/chaise-verte');
  });

  it.each(['/p/absent', '/c/absente'])(
    'handles missing content at %s',
    async (path) => {
      renderRoute(path);
      expect(
        await screen.findByRole('heading', { name: /introuvable/i })
      ).toBeTruthy();
      expect(
        screen.getByRole('link', { name: 'Credo Atelier' })
      ).toBeTruthy();
    }
  );

  it('distinguishes a backend error from missing content', async () => {
    catalog.products.mockRejectedValueOnce(new Error('Backend unavailable'));
    renderRoute('/p/chaise-verte');
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Impossible de charger')
    );
  });

  it('keeps the catalogue admin protected for signed-out visitors', async () => {
    vi.mocked(getCurrentUser).mockRejectedValue(new Error('Signed out'));
    renderRoute('/admin/products');
    expect(
      await screen.findByRole('heading', { name: 'Connexion par SMS' })
    ).toBeTruthy();
    expect(
      screen.queryByRole('heading', { name: 'Produits' })
    ).toBeNull();
  });

  it('preserves dynamic pages and unknown routes', async () => {
    const router = renderRoute('/cart');
    expect(await screen.findByRole('heading', { name: 'Panier' })).toBeTruthy();
    await act(() => router.navigate('/unknown'));
    expect(await screen.findByRole('heading', { name: '404' })).toBeTruthy();
  });
});

describe('Order confirmation', () => {
  const token = 'f880d4ba-92b5-4df6-a6c4-258430871ac4';
  const url = '/checkout/retour?session_id=cs_test_one#token=' + token;
  const key = 'credo:cart:v1:client-a';
  const checkoutKey = 'credo:checkout:v1:client-a';
  const cart = [{ id: 'p1', title: 'Lampe', slug: 'lampe', quantity: 2, currency: 'CAD', price: 25 }];
  const confirmation = {
    reference: 'ABCD12345678', paidAt: '2026-11-27T19:20:00Z', currency: 'CAD', totalCents: 5995,
    testMode: true, fulfillment: { fulfillmentStatus: 'UNFULFILLED' },
  };
  beforeEach(() => {
    localStorage.setItem(key, JSON.stringify(cart));
    sessionStorage.setItem(checkoutKey, JSON.stringify({
      token, cart: JSON.stringify([{ id: 'p1', quantity: 2 }]),
    }));
    orders.receipt.mockResolvedValue({ data: confirmation });
  });

  it('waits for the webhook, clears the matching cart once and can refresh the tracking link', async () => {
    orders.receipt.mockResolvedValueOnce({ data: null });
    renderRoute(url);
    await screen.findByText('Vérification du paiement en cours…');
    expect(JSON.parse(localStorage.getItem(key) ?? '[]')).toHaveLength(1);
    expect(await screen.findByText('Commande #ABCD12345678', {}, { timeout: 4000 })).toBeTruthy();
    expect(orders.receipt).toHaveBeenCalledWith({ id: 'cs_test_one', token }, { authMode: 'apiKey' });
    await waitFor(() => expect(localStorage.getItem(key)).toBe('[]'));
    expect(sessionStorage.getItem(checkoutKey)).toBeNull();
    localStorage.setItem(key, JSON.stringify(cart));
    orders.receipt.mockResolvedValueOnce({ data: { ...confirmation, fulfillment: {
      fulfillmentStatus: 'SHIPPED', carrier: 'Transport Test', trackingNumber: 'AB-123',
      preparingAt: '2026-11-28T19:20:00Z', shippedAt: '2026-11-29T19:20:00Z',
    } } });
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser le suivi' }));
    expect(await screen.findByText('AB-123')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(key) ?? '[]')).toHaveLength(1);
  });

  it('retains a modified cart and ignores a receipt with GraphQL errors', async () => {
    localStorage.setItem(key, JSON.stringify([{ ...cart[0], quantity: 3 }]));
    orders.receipt.mockResolvedValueOnce({ data: confirmation, errors: [{ message: 'offline' }] });
    renderRoute(url);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/ABCD12345678/)).toBeNull();
    expect(sessionStorage.getItem(checkoutKey)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier à nouveau' }));
    expect(await screen.findByText('Commande #ABCD12345678')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(key) ?? '[]')[0].quantity).toBe(3);
  });

  it('does not consume the cart for another attempt or cancellation', async () => {
    const router = renderRoute('/checkout/annule?session_id=cs_test_one#token=' + token);
    await screen.findByText('Votre panier est conservé.');
    expect(orders.receipt).not.toHaveBeenCalled();
    await act(() => router.navigate(url.replace(token, 'f880d4ba-92b5-4df6-a6c4-258430871ac5')));
    await screen.findByText('Commande #ABCD12345678');
    expect(sessionStorage.getItem(checkoutKey)).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(key) ?? '[]')).toHaveLength(1);
  });
});

describe('Merchant orders', () => {
  const order = {
    id: 'cs_test_one', reference: 'ABCD12345678', paidAt: '2026-11-27T19:20:00Z',
    fulfillmentStatus: 'UNFULFILLED',
    totalCents: 5995, currency: 'CAD', testMode: true,
  };
  const second = { ...order, id: 'cs_test_two', reference: '999922223333' };
  const details = {
    fulfillment: { fulfillmentStatus: 'UNFULFILLED' },
    id: order.id, totalCents: 5995, subtotalCents: 5000, deliveryCents: 995, currency: 'CAD',
    lines: [{ name: 'Lampe', quantity: 2, unitCents: 2500 }],
    shipping: {
      name: 'Camille Test', line1: '10 rue Test', line2: 'Appartement 10',
      city: 'Montréal', province: 'QC', postalCode: 'H2X1Y4', country: 'CA',
    },
  };
  beforeEach(() => {
    fetchSession.mockResolvedValue(sessionWithGroups(['MERCHANT']));
    orders.list.mockResolvedValue({ data: { items: [order], nextToken: null } });
    orders.get.mockResolvedValue({ data: details });
  });

  it('loads the shipping address only inside the selected order and never saves it in the cart or URL', async () => {
    const router = renderRoute('/admin');
    fireEvent.click(await screen.findByRole('link', { name: 'Commandes' }));
    const row = await screen.findByRole('button', { name: /ABCD12345678/ });
    expect(orders.list).toHaveBeenCalledWith({ nextToken: null }, { authMode: 'userPool' });
    expect(orders.get).not.toHaveBeenCalled();
    expect(row.textContent).toContain('59,95');
    expect(row.textContent).toContain('Test');
    fireEvent.click(row);
    const dialog = within(await screen.findByRole('dialog', { name: /ABCD12345678/ }));
    expect(await dialog.findByText('Lampe')).toBeTruthy();
    expect(orders.get).toHaveBeenCalledWith({ id: order.id }, { authMode: 'userPool' });
    expect(dialog.getByText(/2 × 25,00/)).toBeTruthy();
    expect(dialog.getByText(/^9,95/)).toBeTruthy();
    expect(dialog.getByText(/59,95/)).toBeTruthy();
    expect(dialog.getByText('Camille Test')).toBeTruthy();
    expect(dialog.getByText(/Appartement 10/)).toBeTruthy();
    expect(router.state.location).toMatchObject({ pathname: '/admin/orders', search: '', hash: '' });
    expect(JSON.stringify(localStorage)).not.toContain('Camille Test');
    fireEvent.click(dialog.getByRole('button', { name: 'Fermer la commande' }));
    expect(screen.queryByText('Camille Test')).toBeNull();
    expect(orders.list).toHaveBeenCalledTimes(1);
  });

  it('prepares, ships and delivers with the merchant session, preserving the paid total', async () => {
    const preparing = { fulfillmentStatus: 'PREPARING', preparingAt: '2026-11-28T11:00:00Z' };
    const shipped = { ...preparing, fulfillmentStatus: 'SHIPPED', shippedAt: '2026-11-29T11:00:00Z',
      carrier: 'Test', trackingNumber: 'AB-123' };
    orders.advance.mockResolvedValueOnce({ data: preparing }).mockResolvedValueOnce({ data: shipped })
      .mockResolvedValueOnce({ data: { ...shipped, fulfillmentStatus: 'DELIVERED', deliveredAt: '2026-11-30T11:00:00Z' } });
    renderRoute('/admin/orders');
    fireEvent.click(await screen.findByRole('button', { name: /ABCD12345678/ }));
    const dialog = within(await screen.findByRole('dialog'));
    const click = async (name: string) => fireEvent.click(await dialog.findByRole('button', { name }));
    await click('Commencer la préparation');
    await click('Expédier le colis');
    fireEvent.change(dialog.getByLabelText(/Transporteur/), { target: { value: 'Test' } });
    fireEvent.change(dialog.getByLabelText(/Numéro de suivi/), { target: { value: 'AB-123' } });
    await click('Confirmer l’expédition');
    expect(orders.advance).toHaveBeenCalledWith({
      id: order.id, expected: 'PREPARING', target: 'SHIPPED', carrier: 'Test', trackingNumber: 'AB-123',
    }, { authMode: 'userPool' });
    await click('Marquer comme livrée');
    await click('Confirmer la livraison');
    await waitFor(() => expect(dialog.queryByText('Confirmer la livraison')).toBeNull());
    expect(dialog.getByText('AB-123')).toBeTruthy();
    expect(dialog.getByText(/59,95/)).toBeTruthy();
    await click('Fermer la commande');
    expect(screen.getByText('Livrée')).toBeTruthy();
  });

  it('confirms cancellation explicitly and refreshes after a conflicting change', async () => {
    orders.advance.mockResolvedValue({ errors: [{ message: 'ORDER_CHANGED' }] });
    renderRoute('/admin/orders');
    fireEvent.click(await screen.findByRole('button', { name: /ABCD12345678/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler la préparation' }));
    expect(screen.getByText(/pas remboursé automatiquement/)).toBeTruthy();
    expect(orders.advance).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }));
    expect(await screen.findByText(/La commande a changé/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }));
    expect(await screen.findByText('Commencer la préparation')).toBeTruthy();
    expect(orders.get).toHaveBeenCalledTimes(2);
  });

  it('recovers from an empty list and a failed page without losing or duplicating rows', async () => {
    orders.list.mockResolvedValueOnce({ data: { items: [], nextToken: null } })
      .mockResolvedValueOnce({ data: { items: [order], nextToken: 'cursor' } })
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ data: { items: [order, second], nextToken: null } });
    renderRoute('/admin/orders');
    expect(await screen.findByText('Aucune commande payée pour le moment.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser les commandes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Afficher plus de commandes' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('#ABCD12345678')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('#999922223333')).toBeTruthy();
    expect(screen.getAllByText('#ABCD12345678')).toHaveLength(1);
    expect(orders.list).toHaveBeenLastCalledWith({ nextToken: 'cursor' }, { authMode: 'userPool' });
    expect(screen.queryByText('Afficher plus de commandes')).toBeNull();
  });

  it('never displays an errored or missing order as a valid delivery', async () => {
    orders.get.mockResolvedValueOnce({ data: details, errors: [{ message: 'Denied' }] })
      .mockResolvedValueOnce({ data: null });
    renderRoute('/admin/orders');
    fireEvent.click(await screen.findByRole('button', { name: /ABCD12345678/ }));
    expect(await screen.findByText('Impossible de charger la commande.')).toBeTruthy();
    expect(screen.queryByText('Camille Test')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Commande introuvable.')).toBeTruthy();
  });
});
