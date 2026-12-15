import { useState } from 'react';
import { Alert, Button, Divider, Stack, Typography } from '@mui/material';
import { ArrowLeft, Copy, RefreshCw } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { formatPrice, fulfillmentLabels } from '@credo/shared';
import { OrderProgress } from '../orders/order-progress';
import { useOrderReceipt } from './use-order-receipt';

export function CheckoutReturn({ cancelled }: { cancelled: boolean }) {
  const { search, hash } = useLocation();
  const id = new URLSearchParams(search).get('session_id');
  const token = new URLSearchParams(hash.slice(1)).get('token');
  if (!cancelled && id && token) {
    return <Receipt key={id + ':' + token} id={id} token={token} />;
  }
  return (
    <Stack spacing={2} alignItems="flex-start">
      <Typography variant="h4" component="h1">
        {cancelled ? 'Paiement interrompu' : 'Lien de confirmation incomplet'}
      </Typography>
      <Typography>Votre panier est conservé.</Typography>
      <Button component={Link} to="/cart" startIcon={<ArrowLeft size={18} />}>Retour au panier</Button>
    </Stack>
  );
}

function Receipt({ id, token }: { id: string; token: string }) {
  const { receipt, phase, refresh } = useOrderReceipt(id, token);
  const [copyMessage, setCopyMessage] = useState('');
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyMessage('Lien privé copié.');
    } catch {
      setCopyMessage('Copie impossible. Le lien de suivi est celui de cette page.');
    }
  }
  return (
    <Stack spacing={2.5} sx={{ maxWidth: 620, mx: 'auto' }}>
      <Typography component="h1" variant="h4">
        {receipt ? 'Commande #' + receipt.reference : 'Confirmation du paiement'}
      </Typography>
      {receipt && (
        <>
          <Stack direction="row" flexWrap="wrap" justifyContent="space-between" gap={1}>
            <Typography fontWeight={600}>{fulfillmentLabels[receipt.fulfillment.fulfillmentStatus]}</Typography>
            <Typography>Total payé : {formatPrice(receipt.totalCents / 100, receipt.currency)}</Typography>
          </Stack>
          {receipt.testMode && <Typography variant="body2" color="text.secondary">Paiement test, aucun débit réel.</Typography>}
          <Divider />
          <OrderProgress state={receipt.fulfillment} paidAt={receipt.paidAt} />
          <Divider />
        </>
      )}
      {phase === 'checking' && <Typography role="status">{receipt ? 'Actualisation…' : 'Vérification du paiement en cours…'}</Typography>}
      {phase === 'pending' && <Alert severity="info">La confirmation n’est pas encore disponible. Vérifiez à nouveau avant de repasser commande.</Alert>}
      {phase === 'error' && <Alert severity="warning">Impossible de vérifier la commande pour le moment. Réessayez avant de repasser commande.</Alert>}
      <Stack direction="row" flexWrap="wrap" gap={1}>
        <Button onClick={refresh} disabled={phase === 'checking'} startIcon={<RefreshCw size={18} />}>
          {receipt ? 'Actualiser le suivi' : 'Vérifier à nouveau'}
        </Button>
        {receipt && <Button startIcon={<Copy size={18} />} onClick={copyLink}>Copier le lien de suivi</Button>}
      </Stack>
      {copyMessage && <Typography role="status">{copyMessage}</Typography>}
      <Button component={Link} to="/" variant="outlined" sx={{ alignSelf: 'flex-start' }}>Retour à la boutique</Button>
    </Stack>
  );
}
