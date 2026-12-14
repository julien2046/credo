import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { X } from 'lucide-react';
import type { OrderDetails, OrderSummary } from '@credo/platform-amplify';
import { formatPrice } from '@credo/shared';
import { useMerchantOrder } from './use-merchant-orders';

export function OrderDialog({
  order,
  onClose,
}: {
  order: OrderSummary;
  onClose: () => void;
}) {
  const { details, phase, retry } = useMerchantOrder(order.id);
  return (
    <Dialog
      open
      onClose={onClose}
      aria-labelledby="order-heading"
      fullWidth
      maxWidth="sm"
      slotProps={{
        paper: {
          sx: {
            m: { xs: 1.5, sm: 4 },
            width: '100%',
            borderRadius: '8px',
            bgcolor: (theme) => alpha(theme.palette.background.paper, 1),
          },
        },
      }}
    >
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ pr: 1.5 }}
      >
        <DialogTitle
          id="order-heading"
          sx={{
            flex: '1 1 auto',
            minWidth: 0,
            pr: 1,
            fontSize: { xs: 17, sm: 20 },
            overflowWrap: 'anywhere',
          }}
        >
          Commande #{order.reference}
        </DialogTitle>
        <Tooltip title="Fermer">
          <IconButton aria-label="Fermer la commande" onClick={onClose}>
            <X size={20} />
          </IconButton>
        </Tooltip>
      </Stack>
      <DialogContent dividers>
        {phase === 'loading' && (
          <Typography role="status">Chargement de la commande…</Typography>
        )}
        {phase === 'missing' && (
          <Alert severity="warning">Commande introuvable.</Alert>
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
            Impossible de charger la commande.
          </Alert>
        )}
        {details && (
          <Stack spacing={2} sx={{ overflowWrap: 'anywhere' }}>
            <Typography variant="body2" color="text.secondary">
              {order.testMode ? 'Paiement test' : 'Paiement'} du{' '}
              {new Date(order.paidAt).toLocaleString('fr-CA', {
                dateStyle: 'long',
                timeStyle: 'short',
              })}
            </Typography>
            <OrderItems details={details} />
            <Divider />
            <Box>
              <Typography component="h3" variant="h6" mb={1}>
                Adresse de livraison
              </Typography>
              <Box
                component="address"
                sx={{ fontStyle: 'normal', lineHeight: 1.6 }}
              >
                <strong>{details.shipping.name}</strong>
                <br />
                {details.shipping.line1}
                <br />
                {details.shipping.line2 && (
                  <>
                    {details.shipping.line2}
                    <br />
                  </>
                )}
                {details.shipping.city}, {details.shipping.province}{' '}
                {details.shipping.postalCode}
                <br />
                {details.shipping.country === 'CA'
                  ? 'Canada'
                  : details.shipping.country}
              </Box>
            </Box>
          </Stack>
        )}
      </DialogContent>
    </Dialog>
  );
}

function OrderItems({ details }: { details: OrderDetails }) {
  const money = (cents: number) => formatPrice(cents / 100, details.currency);
  return (
    <Stack spacing={1.5} sx={{ fontVariantNumeric: 'tabular-nums' }}>
      <Typography component="h3" variant="h6">
        Articles
      </Typography>
      {details.lines.map((line, index) => (
        <Stack
          key={index}
          direction="row"
          justifyContent="space-between"
          gap={2}
        >
          <Box>
            <Typography fontWeight={600}>{line.name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {line.quantity} × {money(line.unitCents)}
            </Typography>
          </Box>
          <Typography sx={{ whiteSpace: 'nowrap' }}>
            {money(line.unitCents * line.quantity)}
          </Typography>
        </Stack>
      ))}
      <Divider />
      <Stack direction="row" justifyContent="space-between">
        <Typography>Sous-total</Typography>
        <Typography>{money(details.subtotalCents)}</Typography>
      </Stack>
      <Stack direction="row" justifyContent="space-between">
        <Typography>Livraison</Typography>
        <Typography>{money(details.deliveryCents)}</Typography>
      </Stack>
      <Stack direction="row" justifyContent="space-between">
        <Typography fontWeight={700}>Total payé</Typography>
        <Typography fontWeight={700}>{money(details.totalCents)}</Typography>
      </Stack>
    </Stack>
  );
}
