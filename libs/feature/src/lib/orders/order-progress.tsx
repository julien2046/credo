import { Box, Divider, Stack, Typography } from '@mui/material';
import { CircleCheck, Circle, CircleX } from 'lucide-react';
import type { Fulfillment } from '@credo/shared';

const date = new Intl.DateTimeFormat('fr-CA', { dateStyle: 'medium', timeStyle: 'short' });

export function OrderProgress({ paidAt, state }: { paidAt: string; state: Fulfillment }) {
  const cancelled = state.fulfillmentStatus === 'CANCELLED';
  const steps: [string, string | null | undefined][] = [
    ['Paiement confirmé', paidAt],
  ];
  if (!cancelled || state.preparingAt) steps.push(['En préparation', state.preparingAt]);
  if (cancelled) steps.push(['Préparation annulée', state.cancelledAt]);
  else steps.push(['Expédiée', state.shippedAt], ['Livrée', state.deliveredAt]);

  return (
    <Stack spacing={1.5}>
      <Stack component="ol" aria-label="Suivi de commande" spacing={1.25} sx={{ listStyle: 'none', p: 0, m: 0 }}>
        {steps.map(([label, at], index) => {
          const last = cancelled && index === steps.length - 1;
          const Icon = last ? CircleX : at ? CircleCheck : Circle;
          return (
            <Stack key={label} component="li" direction="row" gap={1.5} alignItems="center"
              sx={{ color: at ? 'text.primary' : 'text.secondary' }}>
              <Box sx={{ display: 'flex', color: last ? 'error.main' : at ? 'success.main' : 'text.disabled' }}>
                <Icon size={19} aria-hidden />
              </Box>
              <Stack direction={{ xs: 'column', sm: 'row' }} flex={1} justifyContent="space-between">
                <Typography fontWeight={at ? 600 : 400}>{label}</Typography>
                {at && <Typography component="time" dateTime={at} variant="body2" color="text.secondary">
                  {date.format(new Date(at))}
                </Typography>}
              </Stack>
            </Stack>
          );
        })}
      </Stack>
      {state.trackingNumber && (
        <Box sx={{ overflowWrap: 'anywhere' }}>
          <Divider sx={{ mb: 1.5 }} />
          <Typography variant="body2" color="text.secondary">Suivi du colis · {state.carrier}</Typography>
          <Typography fontWeight={600} sx={{ userSelect: 'all' }}>{state.trackingNumber}</Typography>
        </Box>
      )}
    </Stack>
  );
}
