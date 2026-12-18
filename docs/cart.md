# Panier local

Le panier est sauvegarde par client dans le navigateur. Il ne constitue pas une
commande et ses montants ne doivent jamais etre utilises directement pour creer
un paiement.

## Livraison de demonstration

Un panier verifie dont tous les articles sont disponibles donne acces a
`/checkout`. La page reverifie le catalogue avant de proposer une estimation.
Les deux clients de demonstration ont un forfait de **9,95 $ CA**, configurable
avec `delivery.quebecFlatRateCents` dans leur configuration respective. Sans
configuration valide en CAD, la livraison est desactivee.

Le formulaire verifie le courriel, les champs requis et le code postal. Seuls les
codes du Quebec sont acceptes (G, H, J, selon les
[directives de Postes Canada](https://www.canadapost-postescanada.ca/scp/fr/soutien/sujet/directives-adressage/codes-postaux.page)).
Cela ne confirme pas que l'adresse existe. Le total est une estimation avant
taxes. Le serveur reçoit les identifiants, les quantités et le code postal
pour l'estimation. Le nom, le courriel et l'adresse ne sont transmis au
serveur puis à Stripe qu'au clic sur « Payer en mode test ». La boutique
ne les conserve pas dans le panier local.

## Verification du catalogue

A chaque ouverture du panier, les produits publics sont relus via la requete
paginee existante. Le bouton "Actualiser le panier" relance cette verification.

- Les prix, noms et slugs sont actualises ; les quantites sont conservees.
- Un changement de prix est signale avec l'ancien montant.
- Les produits absents, invalides ou dans une autre devise restent visibles,
  mais sont exclus du sous-total et leurs quantites ne sont plus modifiables.
- Les produits en rupture sont egalement exclus du sous-total.
- Une panne reseau conserve le panier et affiche un total non confirme.
- Une suppression pendant la verification n'est pas annulee par sa reponse.
- Les indicateurs de disponibilite sauvegardes ne sont pas consideres comme
  verifies lors du rechargement de l'application.

Le stock actuel est un indicateur disponible/rupture, pas une quantite reservee.
La limite de 99 unites par ligne est une limite d'interface, pas un stock garanti.
Au checkout, le serveur relit la table Product du client, en lecture cohérente,
une fois pour l'estimation et une seconde fois avant Stripe. Il refuse les
lignes en double, non publiées, en rupture, hors CAD ou invalides. Il accepte
1 à 50 produits distincts et 1 à 99 unités par ligne. Les prix et le forfait
proviennent uniquement du catalogue et de la configuration serveur du client.

## Tester Stripe Checkout pour client-a

Depuis la racine du dépôt, avec Node 24, utiliser uniquement la sandbox
`client-a`, le compte Stripe **en mode test** et des données fictives.
Si la destination Stripe et les deux secrets correspondent déjà au déploiement
actuel, passer directement à [l'étape 3](#3-lancer-la-sandbox).

**Après une suppression et une recréation**, reprendre à l’étape 1, même si le
nom `client-a` n’a pas changé. Vérifier l’URL du webhook, les secrets et le
nouveau pool Cognito. Prévoir un nouveau compte marchand et un produit de test
si la boutique est vide. Le catalogue, les images, les comptes et les commandes
de l’ancienne sandbox ne sont pas importés par ces commandes.

Un seul `amplify_outputs.json` est utilisé à la fois. Terminer le test de
`client-a` avant de passer à `client-b`. Chaque sandbox doit utiliser sa propre
destination Stripe et le secret de signature correspondant. Ne pas créer deux
destinations actives pour la même URL.

```sh
node -v
aws sts get-caller-identity --profile julie-credo
```

Sur une nouvelle installation ou après changement du fichier de verrouillage,
lancer `npm ci --include=optional` avant de démarrer les deux terminaux.

### 1. Obtenir l'adresse du webhook

Arrêter un éventuel processus de sandbox pour ce client, puis déployer une fois le backend de test
avec les paiements désactivés. Cette étape crée une URL HTTPS même sans secret :

```sh
CLIENT_ID=client-a STRIPE_ORDERS_ENABLED=false npx ampx sandbox --profile julie-credo --identifier client-a --once
npm run check:orders
node -p "require('./amplify_outputs.json').custom.stripeWebhookUrl"
```

`npm run check:orders` lit **uniquement le fichier local**. Il doit trouver le
groupe `MERCHANT`, les opérations AppSync de paiement et de suivi, la table et
l’URL du webhook. S’il signale des éléments manquants, vérifier que le déploiement
est terminé et que le fichier provient de la bonne sandbox avant de poursuivre.
Un succès ne signifie pas que les secrets sont valides ni que Stripe est activé.

### 2. Connecter Stripe

Dans l'environnement **test** du compte Stripe,
créer une destination de type webhook pour les événements du compte, au format
**snapshot**. Utiliser l'URL affichée ci-dessus (API Gateway, pas le domaine
du storefront). Choisir `checkout.session.completed` et
`checkout.session.async_payment_succeeded`. Relever le secret de signature
`whsec_...` de **cette destination**.

Enregistrer aux invites la clé API `sk_test_…`, puis le secret de signature
`whsec_…` de cette destination (pas celui de Stripe CLI). Ne jamais les mettre
dans le code, une variable publique ou le chat :

```sh
npx ampx sandbox secret set STRIPE_TEST_SECRET_KEY --profile julie-credo --identifier client-a
npx ampx sandbox secret set STRIPE_TEST_WEBHOOK_SECRET --profile julie-credo --identifier client-a
```

### 3. Lancer la sandbox

**Terminal 1.** Arrêter une éventuelle sandbox en cours avec Ctrl+C.
Pour un premier passage sans courriels, exécuter `unset ORDER_EMAIL_FROM ORDER_EMAIL_TEST_TO`.
Pour le second passage, utiliser à la place [l'option SES](#option-courriels-ses).
L'origine de retour Stripe doit correspondre exactement à la boutique, sans barre finale :

```sh
CLIENT_ID=client-a STRIPE_ORDERS_ENABLED=true CHECKOUT_RETURN_ORIGIN=http://localhost:4200 npx ampx sandbox --profile julie-credo --identifier client-a
```

**Terminal 2.** Attendre la fin du déploiement et la régénération de
`amplify_outputs.json`. Vérifier que l’URL affichée est toujours celle de la
destination Stripe, puis lancer ou relancer le serveur local :

```sh
npm run check:orders
node -p "require('./amplify_outputs.json').custom.stripeWebhookUrl"
npm run dev:client-a
```

Garder les deux terminaux ouverts. Ne pas utiliser le port de prévisualisation 4300.

### 4. Du panier au paiement

1. **Marchand, fenêtre normale.** Se connecter par SMS avec le [rôle MERCHANT de cette sandbox](./credo-recap.md#attribuer-ou-retirer-le-rôle-dans-la-sandbox). Dans [Produits](http://localhost:4200/admin/products), publier un produit disponible à **25 $ CA**. Ouvrir [Commandes](http://localhost:4200/admin/orders).
2. **Acheteur, fenêtre privée.** Sur [la boutique](http://localhost:4200), ajouter deux unités de ce produit. Dans le panier, choisir « Continuer vers la livraison ». Saisir des données de test, par exemple Montréal, Québec, `H2X 1Y4`. Cliquer sur « Estimer les frais » : **50,00 $ + 9,95 $ = 59,95 $ CA** avant taxes.
3. Cliquer sur « Payer en mode test ». Vérifier le montant sur Stripe et régler avec la [carte de test Stripe](https://docs.stripe.com/testing) `4242 4242 4242 4242`, date future (ex. `12/34`) et CVC `123`. Rester dans le même onglet jusqu’au retour.
4. **Acheteur.** Attendre la confirmation du webhook. Si elle tarde, cliquer sur « Vérifier à nouveau » sans repayer. Vérifier la référence, **À préparer**, le paiement confirmé et le total. Le panier initial se vide après confirmation, uniquement s’il correspond encore à celui envoyé à Stripe. Cliquer sur « Copier le lien de suivi » et garder la page ouverte. Ce lien privé donne accès au suivi sans connexion : ne pas le publier.
5. **Stripe et marchand.** Vérifier la réponse HTTP 200 de la destination pour `checkout.session.completed`. Dans « Commandes », cliquer sur « Actualiser les commandes » : une seule ligne « Test » doit correspondre à la référence. L’index peut prendre quelques secondes. Ouvrir la fiche et vérifier les articles, les frais et l’adresse. Le suivi acheteur n’affiche ni nom, ni adresse, ni courriel.

### 5. De la préparation à la livraison

Après chaque action du marchand, cliquer sur **Actualiser le suivi** dans la fenêtre acheteur.
Les statuts sont déclarés manuellement par le marchand, sans appel au transporteur.

| Action sur la fiche marchand | Résultat attendu des deux côtés |
| --- | --- |
| « Commencer la préparation » | **En préparation**, avec date. |
| « Expédier le colis », transporteur `Postes Canada`, numéro `TEST-123`, puis « Confirmer l’expédition » | **Expédiée**, date, transporteur et numéro. L’annulation n’est plus offerte. |
| Dans Stripe, [renvoyer le même événement](https://docs.stripe.com/webhooks#manual-retries) à la même destination avec **Resend**, sans nouveau paiement. Fermer la fiche, actualiser la liste puis rouvrir la commande. | HTTP 200, une seule ligne, même référence, même date de paiement, toujours **Expédiée**, suivi conservé. |
| « Marquer comme livrée » puis « Confirmer la livraison » | **Livrée**, avec l’historique daté. Plus aucune transition possible. |

Recharger la liste et rouvrir le lien privé. La même commande doit rester livrée,
avec le même total. Le paiement reste `PAID` pendant tout le parcours.

### Tests complémentaires

- **Avant paiement :** après l’estimation, modifier le prix ou passer en rupture. L’ancien devis doit être refusé avant la redirection. Rétablir le produit et refaire l’estimation.
- **Retour sans paiement :** quitter Stripe avant de payer. Le panier reste intact et aucune commande n’apparaît. Pour le test suivant, ouvrir une nouvelle session de paiement.
- **Après paiement :** changer le prix du produit. La commande conserve les montants payés. Ajouter un article au panier et rouvrir l’ancien lien : le nouveau panier reste intact.
- **Annulation avant expédition :** sur une deuxième commande payée, cliquer sur « Annuler la préparation », puis « Confirmer l’annulation ». Statut final **Annulée**, paiement toujours `PAID`, aucun remboursement Stripe automatique.
- **Accès :** sans connexion, `/admin/orders` demande une connexion SMS. Un utilisateur sans groupe voit « Accès réservé aux marchands ». Enlever le fragment `#token=…` du lien acheteur doit empêcher la consultation du suivi.

### Option courriels SES

Cette option envoie de **vrais courriels de test**. Dans le terminal 1, avant l’étape 3,
remplacer les deux adresses par des identités de test contrôlées et
[vérifiées dans SES](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)
dans la région de la sandbox :

```sh
export ORDER_EMAIL_FROM='expediteur@example.org'
export ORDER_EMAIL_TEST_TO='destinataire@example.org'
```

Relancer la commande sandbox de l’étape 3 après ces exports. Attendre la fin du déploiement.
Pour une nouvelle commande, saisir exactement l’adresse `ORDER_EMAIL_TEST_TO` au checkout. Vérifier les courriels
de confirmation, d’expédition et de livraison, mais aucun au passage en préparation.
Une annulation avant expédition produit un avis distinct. Les liens localhost
s’ouvrent sur la machine qui héberge la boutique. Pour désactiver l’envoi, arrêter la
sandbox, exécuter `unset ORDER_EMAIL_FROM ORDER_EMAIL_TEST_TO` et relancer l’étape 3.

### Diagnostic DynamoDB facultatif

Dans un troisième terminal, utiliser l’identifiant de session Stripe `cs_test_…`
de la commande, pas la référence courte, le numéro de paiement ni le lien privé.
Cette lecture ne demande ni coordonnées ni jeton :

```sh
REGION=$(node -p "require('./amplify_outputs.json').auth.aws_region")
TABLE=$(node -p "require('./amplify_outputs.json').custom.ordersTableName")
SESSION='cs_test_remplacer'
aws dynamodb get-item --profile julie-credo --region "$REGION" \
  --table-name "$TABLE" --key "{\"id\":{\"S\":\"$SESSION\"}}" --consistent-read \
  --projection-expression '#payment, testMode, fulfillmentStatus, totalCents, paidAt, preparingAt, shippedAt, deliveredAt, cancelledAt' \
  --expression-attribute-names '{"#payment":"status"}'
```

Attendu pour le scénario livré : `PAID`, `testMode = true`, `DELIVERED`,
`totalCents = 5995` et les quatre dates de paiement, préparation, expédition et livraison.

### Fonctionnement et limites

Le serveur vérifie la [signature Stripe](https://docs.stripe.com/webhooks/signature)
sur le corps brut, puis relit la session payée, ses articles et son paiement chez
Stripe. Il ne relit pas le catalogue : la commande conserve les montants de
l'achat effectif. Une [écriture conditionnelle DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_PutItem.html)
empêche les doublons, même pour deux livraisons simultanées. En cas d'échec
Stripe ou DynamoDB, le webhook renvoie une erreur pour permettre une nouvelle
tentative. Vérifier les livraisons en erreur dans le Dashboard Stripe.
Les événements non payés, en mode réel, d'une autre boutique ou de sessions
antérieures sans identifiant de déploiement sont ignorés (200, aucune commande).

Sans `CHECKOUT_RETURN_ORIGIN` ou sans `STRIPE_ORDERS_ENABLED=true`, le devis fonctionne pour un `CLIENT_ID`
configuré mais le bouton Stripe reste masqué. En hébergement de test,
utiliser une origine HTTPS, une destination Stripe et des secrets Amplify propres à la branche :
[gestion des secrets](https://docs.amplify.aws/react/build-a-backend/functions/environment-variables-and-secrets/).
Le navigateur utilise les opérations AppSync `quoteCheckout` et
`startTestCheckout`, pas une route React ni une clé Stripe.
Les tentatives répétées d'une même validation utilisent une
[clé d'idempotence Stripe](https://docs.stripe.com/api/idempotent_requests).

**Limites :** test uniquement, sans réservation de stock, taxes, synchronisation
transporteur ni remboursement. Seul le webhook crée les commandes. Le groupe
`MERCHANT` fait avancer leur traitement via `updateOrderFulfillment` ; une mise
à jour concurrente impose de relire la fiche. Le retour Stripe seul ne prouve pas le paiement :
`getOrderReceipt` vérifie l’identifiant et le jeton sur la commande payée enregistrée.
Les anciennes commandes sans jeton restent consultables par le marchand uniquement.
Avant la vente réelle :
valider en sandbox les [droits marchands](./credo-recap.md#16-auth-et-sécurité), limiter les tentatives,
valider zone/tarifs/taxes et définir la conservation des données de commande.

Test automatisé du calcul et du passage à Stripe (sans réseau ni secret) :

```sh
npm exec -- nx run @credo/amplify-backend:test
```

## Test manuel en sandbox

1. Ajouter un produit publie et disponible depuis sa fiche.
2. Ouvrir le panier ; verifier la quantite et le sous-total.
3. Dans un autre onglet admin, modifier le prix du produit.
4. Actualiser le panier : nouveau prix et avertissement doivent apparaitre.
5. Passer le produit en rupture puis actualiser : la ligne reste presente,
   les quantites sont bloquees et le produit est exclu du sous-total.
6. Remettre en stock et actualiser : la ligne redevient disponible.
7. Depublier le produit et actualiser : il devient indisponible.
8. Couper le reseau puis actualiser : le panier doit rester intact avec un
   avertissement. Retablir le reseau et reessayer.
9. Retirer toutes les lignes : le panier vide propose de continuer les achats.

Ne pas utiliser des donnees de production pour ces tests.
