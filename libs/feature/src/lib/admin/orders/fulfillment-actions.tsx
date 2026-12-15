import { useState } from 'react';
import { Alert, Button, Stack, TextField } from '@mui/material';
import { PackageCheck, PackageOpen, Truck } from 'lucide-react';
import type { FulfillmentUpdate } from '@credo/platform-amplify';
import { carrierPattern, nextFulfillment, trackingPattern, type FulfillmentStatus } from '@credo/shared';

type Props = {
  status: FulfillmentStatus;
  saving: boolean;
  onAdvance: (input: Omit<FulfillmentUpdate, 'id' | 'expected'>) => void;
};

export function FulfillmentActions({ status, saving, onAdvance }: Props) {
  const [target, setTarget] = useState<FulfillmentStatus | null>(null);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [invalid, setInvalid] = useState(false);
  const actions = nextFulfillment[status];
  if (!actions.length) return null;

  if (!target) {
    return (
      <Stack direction="row" flexWrap="wrap" gap={1}>
        {actions.includes('PREPARING') && (
          <Button variant="contained" startIcon={<PackageOpen size={18} />} disabled={saving}
            onClick={() => onAdvance({ target: 'PREPARING' })}>Commencer la préparation</Button>
        )}
        {actions.includes('SHIPPED') && (
          <Button variant="contained" startIcon={<Truck size={18} />} onClick={() => setTarget('SHIPPED')}>
            Expédier le colis
          </Button>
        )}
        {actions.includes('DELIVERED') && (
          <Button variant="contained" startIcon={<PackageCheck size={18} />} onClick={() => setTarget('DELIVERED')}>
            Marquer comme livrée
          </Button>
        )}
        {actions.includes('CANCELLED') && (
          <Button color="error" disabled={saving} onClick={() => setTarget('CANCELLED')}>Annuler la préparation</Button>
        )}
      </Stack>
    );
  }

  const shipping = target === 'SHIPPED';
  const cancelling = target === 'CANCELLED';
  const validCarrier = carrierPattern.test(carrier.trim());
  const validNumber = trackingPattern.test(tracking.trim());
  return (
    <Stack component="form" spacing={1.5} onSubmit={event => {
      event.preventDefault();
      if (shipping && (!validCarrier || !validNumber)) {
        setInvalid(true);
        return;
      }
      onAdvance(shipping ? { target, carrier: carrier.trim(), trackingNumber: tracking.trim() } : { target });
    }}>
      {shipping ? (
        <>
          <TextField label="Transporteur" required value={carrier} disabled={saving}
            onChange={e => setCarrier(e.target.value)} error={invalid && !validCarrier}
            helperText={invalid && !validCarrier && 'Nom de transporteur invalide (60 caractères maximum).'} />
          <TextField label="Numéro de suivi" required value={tracking} disabled={saving}
            onChange={e => setTracking(e.target.value)} error={invalid && !validNumber}
            helperText={invalid && !validNumber && 'Lettres, chiffres, espaces et tirets, 80 caractères maximum.'} />
        </>
      ) : (
        <Alert severity={cancelling ? 'warning' : 'info'}>
          {cancelling ? 'Cette annulation est définitive. Le paiement ne sera pas remboursé automatiquement.'
            : 'Le colis a-t-il bien été remis au destinataire ?'}
        </Alert>
      )}
      <Stack direction="row" gap={1} flexWrap="wrap">
        <Button type="submit" variant="contained" color={cancelling ? 'error' : 'primary'} disabled={saving}>
          {saving ? 'Enregistrement…' : shipping ? 'Confirmer l’expédition' : cancelling ? 'Confirmer l’annulation' : 'Confirmer la livraison'}
        </Button>
        <Button disabled={saving} onClick={() => setTarget(null)}>Retour</Button>
      </Stack>
    </Stack>
  );
}
