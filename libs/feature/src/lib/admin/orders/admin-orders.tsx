import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  ListItemButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { ChevronRight, RefreshCw } from 'lucide-react';
import type { OrderSummary } from '@credo/platform-amplify';
import { formatPrice, fulfillmentLabels } from '@credo/shared';
import { OrderDialog } from './order-dialog';
import { useMerchantOrders } from './use-merchant-orders';

const paymentDate = new Intl.DateTimeFormat('fr-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const grid = {
  display: 'grid',
  gridTemplateColumns: {
    xs: 'minmax(0, 1fr) auto 18px',
    md: 'minmax(0, 1fr) minmax(0, 1fr) 150px 120px 18px',
  },
  alignItems: 'center',
  columnGap: { xs: 1, sm: 2 },
  rowGap: 0.5,
  px: { xs: 0, sm: 1.5 },
};

export function AdminOrders() {
  const { orders, phase, refresh, retry, hasMore, loadMore, onStatus } =
    useMerchantOrders();
  const [selected, setSelected] = useState<OrderSummary | null>(null);
  return (
    <Stack spacing={3}>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        gap={1}
      >
        <Typography component="h1" variant="h4" sx={{ fontSize: { xs: 26, sm: 34 } }}>
          Commandes payées
        </Typography>
        <Tooltip title="Actualiser les commandes">
          <span>
            <IconButton
              aria-label="Actualiser les commandes"
              disabled={phase === 'loading'}
              onClick={refresh}
            >
              <RefreshCw size={20} />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>
      {orders.length > 0 && (
        <Box>
          <Box
            sx={{
              ...grid,
              display: { xs: 'none', md: 'grid' },
              color: 'text.secondary',
              pb: 1,
            }}
          >
            <Typography variant="body2">Référence</Typography>
            <Typography variant="body2">Date du paiement</Typography>
            <Typography variant="body2">Préparation</Typography>
            <Typography variant="body2" align="right">Montant payé</Typography>
          </Box>
          <Box
            component="ul"
            sx={{
              listStyle: 'none',
              m: 0,
              p: 0,
              borderTop: 1,
              borderColor: 'divider',
            }}
          >
            {orders.map((order) => (
              <Box
                component="li"
                key={order.id}
                sx={{ borderBottom: 1, borderColor: 'divider' }}
              >
                <ListItemButton
                  component="button"
                  aria-haspopup="dialog"
                  onClick={() => setSelected(order)}
                  sx={{ ...grid, py: 2, width: '100%', textAlign: 'left' }}
                >
                  <Stack
                    component="span"
                    direction="row"
                    flexWrap="wrap"
                    gap={1}
                    alignItems="center"
                  >
                    <Typography
                      component="span"
                      fontWeight={600}
                      color="primary"
                      sx={{ overflowWrap: 'anywhere' }}
                    >
                      #{order.reference}
                    </Typography>
                    {order.testMode && (
                      <Chip size="small" label="Test" component="span" />
                    )}
                  </Stack>
                  <Typography
                    component="time"
                    dateTime={order.paidAt}
                    variant="body2"
                    color="text.secondary"
                    sx={{ gridArea: { xs: '2 / 1 / 3 / 3', md: 'auto' } }}
                  >
                    {paymentDate.format(new Date(order.paidAt))}
                  </Typography>
                  <Chip component="span" size="small" variant="outlined"
                    label={fulfillmentLabels[order.fulfillmentStatus]}
                    color={order.fulfillmentStatus === 'DELIVERED' ? 'success'
                      : order.fulfillmentStatus === 'CANCELLED' ? 'error' : 'default'}
                    sx={{ justifySelf: 'start', gridArea: { xs: '3 / 1 / 4 / 3', md: 'auto' } }}
                  />
                  <Typography
                    component="span"
                    fontWeight={600}
                    sx={{
                      textAlign: 'right',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {formatPrice(order.totalCents / 100, order.currency)}
                  </Typography>
                  <ChevronRight size={18} aria-hidden />
                </ListItemButton>
              </Box>
            ))}
          </Box>
        </Box>
      )}
      {phase === 'loading' && (
        <Typography role="status">Chargement des commandes…</Typography>
      )}
      {phase === 'error' && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={retry}>
              Réessayer
            </Button>
          }
        >
          Impossible de charger les commandes.
        </Alert>
      )}
      {phase === 'ready' && orders.length === 0 && (
        <Typography color="text.secondary">
          Aucune commande payée pour le moment.
        </Typography>
      )}
      {phase === 'ready' && hasMore && (
        <Button onClick={loadMore} sx={{ alignSelf: 'center' }}>
          Afficher plus de commandes
        </Button>
      )}
      {selected && (
        <OrderDialog
          key={selected.id}
          order={selected}
          onStatus={onStatus}
          onClose={() => setSelected(null)}
        />
      )}
    </Stack>
  );
}
