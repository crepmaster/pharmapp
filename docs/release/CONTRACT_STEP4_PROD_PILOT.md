# Contrat — Étape 4 : sécurisation, remise à zéro et premier déploiement de la production (pilote Ghana, zone Madina)

- **Statut** : **PROJET v0.1 — 20/12/2026, rédigé par l'agent, NON FIGÉ.** Aucune ligne de code, aucune ressource GCP ou GitHub, aucune écriture sur `mediexchange` sans gel d'André **et** go explicite distinct du gel. Exception possible : le lot H (§3.1), sur go séparé d'André, à cause de l'exposition constatée le 20/12 (§2.2).
- **Historique** :
  - v0 (20/12) : premier projet. Revue d'architecte (agent Claude) : « gelable après corrections », 7 MAJEURS, 9 MINEURS, sans changement de structure.
  - v0.1 (20/12) : corrections de la revue ; traitement de chaque constat en annexe A ; report du lot H par André (D21).
- **Base** : `main` @ `1f6dc4fd` (fusion du lot `CODEOWNERS`, PR #20).
- **Prolonge** : le contrat de l'étape 3 ([CONTRACT_STEP3_DEPLOY_GHA.md](CONTRACT_STEP3_DEPLOY_GHA.md), FIGÉ v3.6). Ses décisions D1 à D15 et ses exigences `REQ-3-*` restent en vigueur, sauf amendement écrit ici (§4.2, REQ-4-PROOF-01). ADR-002 aussi.
- **Feuille de route** : 1 fusion ✅, 2 sécurité ADC ✅, 3 déploiement contrôlé (staging opérationnel, prod fermée), **4 ce contrat**, 5 facturation, 6 argent réel, 7 zones et transporteur par API.

## 1. Décisions d'André déjà prises

| ID | Décision | Date |
|---|---|---|
| D16 | Pilote financé, sur le projet de production `mediexchange`, pays Ghana. | 01/12 |
| D17 | Les données de production actuelles peuvent être effacées : on repart d'une base vierge, après instantané. | 01/12 |
| D18 | Le règlement des échanges physiques en production est un **prérequis** de cette étape. Le pilote ne s'ouvre pas en « achats seuls ». | 20/12 |
| D19 | Accra fonctionne avec un **transporteur central** (SCS). Ses prix sont fixes : un prix intrazone, un prix interzone. Le cas intra ou interzone est connu à l'acceptation de la transaction ; aucun devis par API. | 20/12 |
| D20 | Le pilote est **limité à la zone Madina** de la carte SCS. | 20/12 |

## 2. État constaté (vérifié dans le code le 20/12/2026, sauf mention)

### 2.1 Circuit de déploiement
1. La prod est fermée par deux verrous indépendants :
   - `remotePhasesEnabled: false` dans le profil prod (`scripts/deployProfiles.mjs:175`) ;
   - `checkPromotionImplemented` refuse tout `expand` d'un profil qui exige une promotion (`PROMOTION_CHECK_NOT_IMPLEMENTED`, `scripts/deployChecks.mjs:160-176`), car REQ-3-PROMO-02/04 et REQ-3-PROD-03 ne sont pas codés.
2. Le profil prod n'a pas d'emplacement de preuve (`proofDocId: null`, `deployProfiles.mjs:154`). La phase `contract` exige, pour **tout** profil, le reçu de recette du SHA, relu dans Firestore (`DEMO_RECETTE_MISSING`, `scripts/deploy.mjs:590`). La prod n'a pas de recette (`recette: null`).
3. L'artefact `promotion-<phase>.json` ne contient que `{project, profile, phase, sha, functionsArtifactHash, at}` (`deploy.mjs:772-776`). Il ne porte **aucun** reçu de recette.
4. `allowedDeletions` prod est vide (`deployProfiles.mjs:163`).
5. Restent ouverts de l'étape 3 (§8, points 5 et 6) : L4 prod (mutations IAM du §3.3 : pool WIF, compte `deployer-ci@mediexchange`, liaison, rôles), preuves P4, P6 côté prod, P7, P0b, P0c.
6. Le code de PROMO-02/04 ne s'exécute jamais sur staging (`promotionRequired: false`). Sa première exécution réelle aura lieu en prod ; d'ici là, seules les fixtures de P1 le couvrent.
7. Candidat de promotion à ce jour : `419f11b9`, cycle staging complet le 20/12 (runs #13 à #17). Il ne contiendra aucun des lots de ce contrat : un nouveau cycle staging sera nécessaire.

### 2.2 Sécurité — exposition constatée le 20/12/2026
8. **`createAdminUser` crée un `super_admin` sans authentification.** Endpoint HTTP public (`functions/src/auth/unified-auth-functions.ts:348`) ; la vérification est un `TODO` commenté (l.367-372). Un POST anonyme portant e-mail, mot de passe, nom et `"role": "super_admin"` crée un utilisateur Auth et un document `admins/{uid}` avec `role: "super_admin"`, `isActive: true`, `permissions: ["all"]` (`functions/src/shared/auth/unified-auth-service.ts`, `createAdminUser` et `getCollectionName` → `admins`).
9. Ce document ouvre :
   - les callables d'administration : `upsertCity.ts:101`, `setPharmacyActive.ts:47`, `setCourierActive.ts:47`, `setCountryLicenseConfig.ts:183`, `adminVerifyPharmacyLicense.ts:79`, `backfillLicenseGracePeriod.ts:61`, `requestPlatformPayout.ts:72`, `resolvePlatformPayout.ts:74` ;
   - **par les Rules, l'écriture directe** de `system_config/{docId}` (`firestore.rules:479-481` : frais, `licenseRequired`, opérateurs mobile money), la création de `deliveries` (l.437), les plans (l.71) et d'autres collections (l.45-65, 140, 372, 404).
10. **Exposé sur les deux projets.** Un GET sans contenu, le 20/12 vers 15 h (heure du poste), renvoie `405 {"success":false,"error":"Method not allowed. Use POST."}` sur `mediexchange-staging` **et** sur `mediexchange`. C'est la réponse du code de la fonction : l'accès public est ouvert. La prod tourne sur du code antérieur ; la réponse identique laisse penser qu'il s'agit du même code (non prouvé).
11. Aucune application n'appelle cet endpoint. Le panneau d'administration crée les admins par écriture client dans `admins` (`admin_panel/lib/services/admin_auth_service.dart:114-158`), que les Rules refusent (`firestore.rules:83`). L'écran de connexion admin affiche en production un bouton « Create Test Admin (Dev Only) » (`admin_panel/lib/screens/admin_login_screen.dart:47-57`, `:314`) : il crée le compte Auth `admin@mediexchange.com`, connecte le navigateur sous ce compte, puis échoue sur l'écriture `admins`. Aucun e-mail ne part (l'envoi suit l'écriture refusée).
12. **Sept endpoints HTTP sont retirés sur staging seulement.** Ils renvoient 410 quand le projet est `mediexchange-staging`, et s'exécutent normalement sur tout autre projet, donc en prod avec le même SHA :
    - `retireLegacyOnStaging` (`functions/src/index.ts:125-130`) : `topupIntent` (l.247), `momoWebhook` (l.441), `orangeWebhook` (l.475), `createExchangeHold` (l.509), `exchangeCapture` (l.660) ;
    - `retireTerritorylessRegistrationOnStaging` (`unified-auth-functions.ts:6-10`) : `createPharmacyUser`, `createCourierUser`. Publics et sans authentification, ils créent des comptes sans ville, hors de `createPharmacyRegistration`.

    Le cycle staging n'exerce donc jamais leur comportement prod.
13. `topupIntent` écrit un document `payments` en `pending` sans aucun appel au fournisseur (`index.ts:313-319`). Le webhook correspondant règle un paiement d'après son identifiant (lecture de la revue, corps complet non relu).
14. Le compte d'exécution par défaut des Functions **staging** (`761704056322-compute@`) porte `roles/editor` (runbook L4, §F, constat A2). Celui de la prod n'a pas été observé ; c'est probablement le même défaut Google. REQ-3-IAM-03 le fait constater à cette étape.

### 2.3 Règlement des échanges physiques (bloquant)
15. `completeExchangeDelivery` exige, pour un échange physique, les deux lots en `received_pending` **et** `sandboxJourney.returnPhase === "return_delivered"` (`functions/src/completeExchangeDelivery.ts:426-448`). La condition de règlement en production lit donc un champ préfixé « sandbox ».
16. Le prédicat « échange physique » vaut `type === "exchange" && stockTransit?.version === 1` (l.426-427). Seul `acceptExchangeProposal` pose `stockTransit`. Le pont des demandes de médicament en mode échange crée une livraison **sans** `stockTransit` (`functions/src/lib/requestProposalBridge.ts:677` et suivantes) : pour cette livraison, le règlement passe sans aucun événement de livraison.
17. Écrivains : `advanceCourierDelivery` (production) ne fait que l'enlèvement de l'aller, `reserved` → `in_transit` (`advanceCourierDelivery.ts:107-118`). La réception de l'aller, l'enlèvement et la livraison du retour ne sont écrits que par `sandboxDeliveryAdvance`, qui refuse à l'appel hors sandbox. **Aucun échange physique ne peut être réglé en prod.**
18. Chemin de récupération : `terminateExchangeDelivery` refuse dès qu'un lot a été enlevé (« A collected exchange lot cannot be restored automatically; incident review required », `terminateExchangeDelivery.ts:297-305`). Aucun outil ni procédure d'incident n'existe.

### 2.4 Autres défauts préexistants (non corrigés)
19. `upsertCity` réécrit tout l'objet ville sans `exchangeFee` (`upsertCity.ts:171-190`). Une sauvegarde depuis l'admin efface `exchangeFee`, avec repli silencieux sur `deliveryFee × 1.2` (`functions/src/lib/exchangePipeline.ts:629-634`). Même défaut sur les devises : `CurrencyOption.toMap()` ne porte ni `minWithdrawalMinor` ni `sandboxMaxCreditMajor` (`admin_panel/lib/models/currency_option.dart:37-48`).
20. Les frais sont arrondis à l'unité (`Math.round`, `exchangePipeline.ts:629-634`) : un tarif de 25,50 GHS deviendrait 26.
21. Demandes de médicament : le pont achat fixe le frais à 12 % du prix, sans regarder la ville (`requestProposalBridge.ts:352`). Le pont échange : voir §2.3-16.
22. Aucun contrôle d'unicité du numéro de licence : deux comptes peuvent s'inscrire avec la même licence (`createPharmacyRegistration.ts`, aucune requête sur `licenseNumber`).
23. Les notifications sont écrites dans `notifications/{uid}/inbox/{id}` sans créer le document parent `notifications/{uid}` (`functions/src/notifications.ts:29-38`). Un comptage ou une suppression par collection de premier niveau ne les voit pas.

### 2.5 Paiement et secrets
24. Les Functions déclarent six secrets Secret Manager : `MOMO_CALLBACK_TOKEN`, `ORANGE_CALLBACK_TOKEN` (`index.ts:119-120`), `MTN_MOMO_SUBSCRIPTION_KEY`, `MTN_MOMO_API_USER`, `MTN_MOMO_API_KEY` (`mtnMomoCheckStatus.ts`, `mtnMomoTopupIntent.ts`), `PAYSTACK_SECRET_KEY` (`paystackTopupIntent.ts`, `paystackWebhook.ts`). Le déploiement échoue si l'un manque (runbook L4, « Constats issus du source », point 4).
25. `paystackTopupIntent` n'écrit son document qu'après une réponse de Paystack ; `mtnMomoTopupIntent` échoue à l'obtention du jeton avant toute écriture (lecture de la revue). Seul `topupIntent` crée un paiement en attente sans fournisseur (§2.2-13).
26. Paystack ne couvre que la recharge. Aucun versement réel n'existe (constat du 01/12).

### 2.6 Données de référence et comptes
27. Aucun **script** relu n'écrit `system_config` en prod : `seedStaging.mjs` refuse tout projet qui ne finit pas par `-staging` (l.63). En revanche, le panneau d'administration écrit `system_config/main` par le client, sous les Rules (super_admin) : onglets de configuration, et `MigrationService.migrateToV1`, qui écrase tout le document (`admin_panel/lib/services/migration_service.dart:218`).
28. L'essai gratuit dure 30 jours par défaut et démarre à la vérification de la licence (`functions/src/lib/startTrialForPharmacy.ts:40`).
29. `cityCode` est figé contre toute modification par le client, pour les pharmacies et les coursiers (`firestore.rules:213-222`, `:333`). Une migration ne peut passer que par le serveur.
30. Les Storage Rules ne figurent pas dans `firebase.json` : le circuit ne les déploie jamais. Aucune application n'utilise Storage (lecture de la revue).
31. Contenu actuel de la prod : **non inventorié.** Connu : 3 admins désactivés dans Auth le 03/12 ; dernière connexion Auth le 20/07/2026 ; Functions sur du code de mai (42 fonctions à l'époque).

### 2.7 Données du pilote (hors dépôt)
32. Liste du Pharmacy Council « in good standing 2024 » : 3745 pharmacies ; 205 distinctes dont l'adresse cite un quartier de la zone Madina de SCS. Extraction conservée hors dépôt (dépôt public). La liste date de 2024 : le statut se renouvelle chaque année.
33. Format des licences : la règle `^PC/[A-Z]{2,3}/[A-Z]{1,2}/[0-9]{3,5}[A-Z]?$` couvre les 3745 numéros. La règle stricte (région connue, type connu, 5 chiffres ou 4 chiffres + lettre) en couvre 3740 ; les 5 autres ressemblent à des coquilles de la liste.
34. Licences en double : les 3746 lignes ont été regroupées par numéro de licence normalisé. Les 123 numéros présents deux fois le sont avec un nom **et** une adresse identiques ; **aucun** numéro n'apparaît avec deux adresses ou deux noms différents. Les succursales d'une même chaîne ont chacune leur licence (Ernest Chemists : 45 au niveau national). Ce résultat vaut pour la liste 2024 ; il sera refait sur la liste 2026.

## 3. Périmètre

### 3.1 Lots

- **H — Fermeture de `createAdminUser` (urgent, reporté par André le 20/12, D21).**
  - **H0, par André, sans code** : retirer l'accès public au service Cloud Run `createadminuser` dans les deux projets (Console → Cloud Run → service → Sécurité → « Exiger l'authentification »). Réversible. Sur la prod, c'est une mutation IAM hors de la liste fermée du §3.3 de l'étape 3. **H0 prod est obligatoire avant l'instantané** (REQ-4-RESET-02), même si H reste reporté.
  - **H1, code** : l'export `createAdminUser` est retiré de `functions/src/index.ts`, avec son gestionnaire HTTP. `allowedDeletions` reçoit `createAdminUser` pour les deux profils.
  - **H2, recherche de traces, par André, avant la remise à zéro** : documents `admins` et comptes Auth inconnus ; modifications de `system_config` (`updatedByAdminId`, `updatedAt`) par un compte inconnu ; journaux Cloud Run des POST vers `createadminuser` sur 30 jours. Dans les deux projets.
- **S — Surface HTTP prod** (REQ-4-SEC-01) : les sept endpoints du §2.2-12 sont retirés de `main` et ajoutés à `allowedDeletions` des deux profils ; le bouton « Create Test Admin » est retiré du panneau (REQ-4-SEC-02).
- **L1 — Promotion et ouverture de la prod dans le circuit.**
  - Implémenter REQ-3-PROMO-02/04 et REQ-3-PROD-03, sans les assouplir.
  - Emplacement de la preuve prod (D22, REQ-4-PROOF-01).
  - Comportement de `contract` prod (REQ-4-PROMO-02).
  - Liste `allowedDeletions` prod tirée de l'inventaire (REQ-4-DEL-01).
  - Ouverture de la prod (REQ-4-OPEN-01).
  - PROD-03 impose un step dédié dans `deploy.yml` : ce fichier est poussé par André (D13).
- **L2 — Règlement des échanges physiques en production** (REQ-4-SETTLE-*).
- **L3 — Correctifs de configuration** : `upsertCity` et `upsertCurrency` (REQ-4-CONF-01), précision des frais (REQ-4-CONF-02), unicité de la licence (REQ-4-CONF-06), garde sur la migration de configuration (REQ-4-CONF-07).
- **L4 — Demandes de médicament pendant le pilote** : désactivées côté serveur en prod, ou corrigées (D23).
- **L4p — Infrastructure prod**, par André depuis Cloud Shell, selon un runbook à écrire sur le modèle de `L4_STAGING_RUNBOOK.md` (REQ-4-INFRA-*).
- **L5 — Outils de données prod**, scripts relus, exécutés par André depuis Cloud Shell : inventaire en lecture seule, instantané, remise à zéro nominative, écriture de `system_config`, création des comptes admin (REQ-4-RESET-*, REQ-4-CONF-03, REQ-4-SEC-05). Fusionné **avant** les autres lots de code (§8).
- **L6 — Paramètres du pilote** : licence Ghana, ville du pilote, compte coursier SCS, comptes admin, calendrier d'ouverture (REQ-4-PILOT-*).
- **L7 — Cycle complet** : cycle staging de 5 phases sur le SHA candidat, puis `preflight`, `expand`, `contract`, `verify` prod, puis contrôle manuel prod sans argent.

### 3.2 Hors périmètre
- Argent réel : clé Paystack live, versements, retraits réels (étape 6).
- Facturation, dont la facture à l'acheteur demandée par l'Ordre (étape 5).
- API du transporteur, zones et prix interzone (étape 7). Pendant le pilote Madina, toutes les livraisons sont intrazone.
- Annuaire pré-rempli des pharmacies et activation par invitation (idée d'André du 20/12) : lot séparé, après cette étape.
- Gestion d'un groupe à plusieurs succursales sous un même compte.
- Applications mobiles natives.

## 4. Exigences

### 4.1 Sécurité
- `REQ-4-SEC-01` — Aucun endpoint public ne crée ou n'élève un compte sans authentification et autorisation vérifiées côté serveur. `createAdminUser` (H1) et les sept endpoints du §2.2-12 (S) sont supprimés des deux projets. Le rapport du lot S classe **chaque** export `onRequest` restant : authentification exigée, webhook signé, ou public assumé avec motif. Un test échoue :
  - si un nouvel export HTTP apparaît sans être classé ;
  - si un gestionnaire HTTP change de comportement selon l'identifiant du projet (hors garde sandbox `sandboxGate`).
- `REQ-4-SEC-02` — Le bouton « Create Test Admin (Dev Only) » et sa méthode sont retirés du panneau d'administration.
- `REQ-4-SEC-03` — **Secrets inertes jusqu'à l'étape 6.** Les six secrets existent dans Secret Manager prod avec des valeurs aléatoires : jamais une clé de test Paystack, jamais une clé sandbox MTN. Preuve : après un appel à **chaque** point d'entrée de recharge exporté, aucun document `payments` n'existe ; un webhook est rejeté.
- `REQ-4-SEC-04` — Compte d'exécution des Functions : selon D24. **Résiduel écrit** : tant que le compte de déploiement a `actAs` sur un compte d'exécution qui porte Editor (ou sur `@appspot`, écart de REQ-3-IAM-03), il peut lire les données en déployant du code ; REQ-4-PROOF-01 ne borne que ses droits directs.
- `REQ-4-SEC-05` — Juste avant l'écriture de `system_config` puis après la création des admins : les comptes Auth de la prod sont **exactement** André en `super_admin` et ceux listés en D27, et le décompte récursif de toutes les collections (REQ-4-RESET-03) ne montre que les documents attendus.

### 4.2 Circuit et promotion
- `REQ-4-PROMO-01` — REQ-3-PROMO-02/04 et REQ-3-PROD-03 sont implémentés tels qu'écrits à l'étape 3. Les réponses de l'API GitHub utilisées par les tests sont des fixtures capturées sur de vrais runs (règle P1 de l'étape 3). PROD-03 s'applique aux deux profils, pour que staging répète le step dédié.
- `REQ-4-PROMO-02` — Pour la prod, `contract` n'exige pas de reçu de recette prod. Il **rejoue le contrôle PROMO-02/04 complet** pour le SHA. Le run staging `contract` vert de ce SHA, que PROMO-02 exige, a lui-même relu le reçu de recette dans Firestore : c'est lui qui tient lieu de reçu. Aucun interrupteur par profil ne permet de sauter ce contrôle.
  - **Staging qui bouge entre `expand` et `contract` prod** : le `contract` prod est refusé. La prod garde alors les nouvelles Functions avec les anciennes Rules. Sortie : refaire le cycle staging complet du même SHA, puis relancer `contract` prod. Mode opératoire : aucun `expand` staging entre un `expand` prod et le `contract` prod qui le suit.
- `REQ-4-PROOF-01` — **Amende REQ-3-RECETTE-01/04 si D22 retient le bucket.** Le compte de déploiement prod n'a aucun droit IAM direct de lecture sur les données métier (wallets, ledger, pharmacies). Selon D22 :
  - (A) bucket pour les deux profils : amendement écrit de RECETTE-01/04 (qui disent « Firestore »), et tests d'équivalence sur la fraîcheur du reçu, l'effacement du reçu par un nouvel `expand`, les points de reprise, et une écriture conditionnelle par génération d'objet ;
  - (B) bucket pour la prod seule : staging inchangé, et le chemin bucket répété sur staging par une écriture puis une relecture en parallèle, comparées à la preuve Firestore ;
  - (C) base Firestore nommée pour la preuve prod, sous condition IAM : même code que staging, seul le nom de base change. Faisabilité à vérifier dans la documentation officielle.
- `REQ-4-DEL-01` — `allowedDeletions` prod = liste nominative des fonctions présentes en prod et absentes de `main`, figée par André après l'inventaire du point 2 du §8 et intégrée au code du point 5. Elle contient au moins `createAdminUser` et les sept endpoints du §2.2-12.
- `REQ-4-DEL-02` — Si l'inventaire montre une fonction de `main` sous une autre plateforme, une autre région ou un autre déclencheur (`UNSAFE_MIGRATION_REQUIRED`, REQ-3-DEL-02), l'étape s'arrête. André décide par écrit de la sortie. Supprimer toutes les fonctions n'est pas une sortie : `expand` refuse alors faute d'instantané complet.
- `REQ-4-OPEN-01` — L'ouverture de la prod est une seule modification relue : retrait de `PROMOTION_CHECK_NOT_IMPLEMENTED` et `remotePhasesEnabled: true`, avec L1 prouvé par tests. Elle est fusionnée **après** la remise à zéro de la prod (§8 point 4) et avant le cycle staging du SHA candidat. La fenêtre « circuit ouvert sur une prod non remise à zéro » n'existe donc pas.

### 4.3 Règlement des échanges physiques
- `REQ-4-SETTLE-01` — Quatre événements canoniques, écrits par un callable de production : enlèvement de l'aller (existe déjà), réception de l'aller, enlèvement du retour, livraison du retour. Chacun est réservé au coursier assigné, ordonné, transactionnel et idempotent. Aucun ne déplace d'argent ni de stock ; seul le règlement final le fait, inchangé. Les valeurs de `delivery.status` pendant le retour restent compatibles avec la précondition du règlement (`picked_up` ou `in_transit`, `completeExchangeDelivery.ts:394-396`), ou celle-ci est modifiée et testée.
- `REQ-4-SETTLE-02` — La condition de règlement lit des champs canoniques, **et non plus** `sandboxJourney`. Elle est en **échec fermé** : toute livraison liée à une proposition de type échange sans `stockTransit` v1 est refusée au règlement, avec un test par producteur de livraisons. L'aide sandbox de staging écrit les **mêmes** champs par le **même** cœur de transition ; l'API du transporteur (étape 7) devra appeler ce cœur. L'autorisation est vérifiée dans le cœur : en prod, seul le coursier assigné ; le mode où acheteur ou vendeur joue le coursier reste limité au sandbox, explicitement.
- `REQ-4-SETTLE-03` — **Chemins de récupération spécifiés et testés en premier** :
  - coursier qui abandonne ou est réassigné en cours de route ;
  - annulation après l'enlèvement de l'aller ;
  - lot aller livré mais retour jamais enlevé ;
  - quatre événements faits mais règlement jamais appelé (seul le coursier assigné peut régler) ;
  - double appel ; appel hors ordre.

  Pour un lot déjà enlevé (§2.3-18), une procédure d'incident admin est écrite, avec son outil ou son runbook. Elle ne laisse jamais de stock réservé sans propriétaire.
- `REQ-4-SETTLE-04` — La recette staging règle l'échange par le chemin de production, **et non plus** par `sandboxDeliveryAdvance`. Un test prouve que le règlement est refusé quand un seul des quatre événements manque, pour chaque producteur de livraisons d'échange.
- `REQ-4-SETTLE-05` — Écrans de l'app coursier en prod (`SANDBOX_UX` faux) : les quatre événements sont accessibles, couverts par des tests de widgets. Un essai manuel est fait sur un build staging construit avec `SANDBOX_UX=false` : il traite le doute A8 de l'étape 3 sans attendre l'argent réel.

### 4.4 Configuration
- `REQ-4-CONF-01` — `upsertCity` et `upsertCurrency` ne réécrivent que les champs qu'ils possèdent. `exchangeFee`, `minWithdrawalMinor` et tout champ inconnu sont conservés. Un test reproduit chaque effacement avant correction.
- `REQ-4-CONF-02` — Précision des frais : si les prix SCS comportent des pesewas, aucun arrondi silencieux (D28). Sinon, frais entiers validés à l'écriture. Les frais de la ville du pilote sont **strictement positifs** : avec un frais nul, un échange s'accepte sans solde (`acceptExchangeProposal.ts:383-385`).
- `REQ-4-CONF-03` — Le contenu de `system_config/main` prod est **figé par écrit avant l'écriture**, puis relu après :
  - pays : Ghana seul activé ;
  - devise : GHS ;
  - ville du pilote selon D25, avec `deliveryFee` = prix intrazone SCS et `exchangeFee` = prix aller-retour SCS ;
  - champs licence du Ghana selon D26 ;
  - aucun opérateur mobile money avec `enabled` et `supportsPayouts` à la fois (TD-MSISDN-AUDIT satisfait par construction) ;
  - plans d'abonnement selon D29.

  **Résiduel écrit** : après l'écriture, ce contenu reste modifiable par tout `super_admin` depuis le panneau, sans revue (§2.6-27). D27 limite qui détient ce rôle.
- `REQ-4-CONF-04` — Les audits marqués BLOQUANTS (TD-MSISDN-AUDIT, TD-LICENSE-REGISTRATION-AUDIT) et les audits de préparation pays/villes sont exécutés sur la prod après l'écriture de `system_config` ; leurs sorties sont consignées.
- `REQ-4-CONF-05` — Les valeurs qui pilotent un comportement (frais, règle de licence, délai de grâce, durée d'essai) passent par la revue d'architecte avant leur écriture en prod.
- `REQ-4-CONF-06` — Un numéro de licence ne peut être porté que par une seule pharmacie active : refus serveur à l'inscription et à la correction de licence. Fondement : §2.7-34. Si la liste 2026 montrait une licence partagée par deux succursales, l'admin dispose d'une exception écrite et tracée plutôt que d'un refus définitif.
- `REQ-4-CONF-07` — La migration qui écrase `system_config/main` (`MigrationService.migrateToV1`) n'est pas exécutable sur la prod : retirée du build prod, ou refusée si le document existe.

### 4.5 Remise à zéro de la prod
- `REQ-4-RESET-01` — **Inventaire en lecture seule d'abord**, consigné :
  - collections Firestore **récursivement** (sous-collections comprises, y compris sous des documents parents inexistants, §2.4-23), avec le nombre de documents par chemin ;
  - nombre d'utilisateurs Auth et liste des admins ;
  - buckets et objets Storage, et release des Storage Rules ;
  - Functions (nom, région, plateforme, runtime, déclencheur) ;
  - sites et versions Hosting ; release Rules ; index ;
  - noms des secrets ; fournisseurs Identity Platform et domaines autorisés ; applications web enregistrées.
- `REQ-4-RESET-02` — **Instantané avant toute suppression**, après H0 prod vérifié (403) :
  - export géré Firestore vers un bucket dédié du projet prod, rétention d'au moins 90 jours ;
  - export Auth avec ses paramètres de hachage ;
  - copie des objets Storage s'il y en a.

  Chaque export est vérifié terminé et compté. La restauration n'est pas prouvée, parce que les données n'ont pas de valeur (D17) : résiduel écrit (D30).
- `REQ-4-RESET-03` — **Suppression nominative et récursive** : exactement les chemins de l'inventaire, figés par André, supprimés avec leurs sous-collections. Un chemin apparu après l'inventaire arrête l'opération. Le « zéro » est mesuré par des requêtes de groupe de collections, pas par le premier niveau. Tous les utilisateurs Auth sont supprimés, dont les 3 admins désactivés. Les objets Storage sont supprimés. Les index ne sont pas touchés (TD-IDX-ORPHANS).
- `REQ-4-RESET-04` — **Exécution** : par André, depuis Cloud Shell, sous son identité, avec les scripts de L5 extraits au SHA relu. Jamais depuis le poste (étape 2). Le compte de déploiement ne reçoit aucun droit sur les données. Chaque script :
  - exige `--project=mediexchange` explicite et une confirmation qui répète le nom du projet ;
  - tourne à blanc par défaut ;
  - refuse si l'inventaire courant diffère de l'inventaire figé (empreinte) ;
  - n'écrit rien hors de son périmètre.
- `REQ-4-DATA-01` — **Contrôle d'André avant chaque phase de données prod** (prolonge REQ-3-DATA-01), consigné :
  1. avant l'instantané : H0 prod vérifié ; inventaire courant = inventaire figé ; aucune connexion Auth récente ;
  2. avant la suppression : exports terminés et comptés ;
  3. après la suppression : décompte récursif à zéro ; zéro compte Auth ;
  4. avant l'écriture de `system_config` : REQ-4-SEC-05 (aucun compte ni document apparu depuis la suppression) ; document absent ; frais = prix SCS reçus par écrit, strictement positifs ;
  5. après la création des admins : REQ-4-SEC-05.

### 4.6 Infrastructure (L4p)
- `REQ-4-INFRA-01` — Les mutations IAM du §3.3 de l'étape 3 (WIF, compte de déploiement, liaison à l'environnement `production`, rôles), puis P4, P6 côté prod, P7 et P0b.
- `REQ-4-INFRA-02` — Liste fermée des autres mutations, chacune consignée :
  - prod : versionnement du bucket des sources ; APIs ; politique de nettoyage Artifact Registry ; applications web enregistrées et variables de dépôt `PHARMAPP_PROD_*` (D12) ; Identity Platform et Email/Password ; domaines autorisés d'Auth pour les deux sites (nécessité à vérifier) ; cibles Hosting ; six secrets inertes (REQ-4-SEC-03) ; bucket d'export (REQ-4-RESET-02) ; stockage de la preuve (D22) ; Storage Rules « tout refuser » posées par André ;
  - prod et staging : compte d'exécution dédié selon D24. Le code étant identique pour les deux projets (PROMO-01), le même nom de compte existe dans les deux, ce qui change l'identité d'exécution de Functions déjà prouvées sur staging.
- `REQ-4-INFRA-03` — **Permissions de création.** Le premier `expand` prod **crée** des fonctions, alors que staging n'a fait que des mises à jour. Les permissions de création (dont `run.services.setIamPolicy` et `cloudfunctions.functions.setIamPolicy`, constat 7 du runbook L4) sont listées dans le runbook L4p et vérifiées avant le premier `expand`. Aucun ajout par tâtonnement en prod (REQ-3-IAM-02).
- `REQ-4-INFRA-04` — Accès public des Functions : seules les fonctions d'une liste écrite sont invocables par `allUsers` (callables, webhooks, `health`, inscription). La faisabilité d'un contrôle automatique en `verify` est à établir. À défaut, contrôle manuel consigné. Après H0, le 403 est recontrôlé après chaque déploiement staging, jusqu'au déploiement de H1.

### 4.7 Paramètres du pilote
- `REQ-4-PILOT-01` — Le commerce est confiné à la zone Madina. Avec D25 option A, le refus `cross_city` existant suffit : il s'applique dans `createExchangeProposal`, `acceptExchangeProposal`, `assignCourierToDelivery`, `completeExchangeDelivery` et le pont des demandes (`functions/src/lib/tradeCurrencyGuard.ts:142`). À la vérification de la licence, l'admin contrôle que l'adresse est dans la zone, d'après la liste des quartiers SCS de la zone Madina.
- `REQ-4-PILOT-02` — Coursier : selon D31.
- `REQ-4-PILOT-03` — **Aucun mouvement d'argent en prod avant l'étape 6.** Aucune recharge ne crédite (REQ-4-SEC-03), et les frais sont strictement positifs (REQ-4-CONF-02) : achats et échanges ne peuvent pas aboutir faute de solde. L'étape 4 ouvre au mieux l'inscription, la licence et l'inventaire (D32).
- `REQ-4-PILOT-04` — Succursales : chaque succursale a son compte et sa licence (REQ-4-CONF-06). Le nom affiché permet de les distinguer : l'admin vérifie, à la validation de la licence, que le nom porte la localité quand l'enseigne compte plusieurs succursales (ex. « Ernest Chemists – Madina Zongo »).
- `REQ-4-PILOT-05` — Calendrier de l'essai gratuit : selon D33.

### 4.8 Vérification et sortie
- `REQ-4-VERIFY-01` — `verify` prod selon REQ-3-RECETTE-03 ; `build-info.json` public des deux sites prod = `{mediexchange, SHA promu, prod}`.
- `REQ-4-SMOKE-01` — Contrôle manuel prod sans argent :
  - connexion `super_admin` et lecture de la configuration ;
  - deux comptes pharmacie de test et un compte coursier de test, en zone Madina ;
  - vérification d'une licence de test ;
  - publication d'un article, et visibilité de cet article depuis l'autre compte ;
  - aucune recharge ne crée de document `payments`.

  Les comptes de test sont ensuite supprimés par l'outil de L5, et la suppression est consignée.

## 5. Preuves d'acceptation

| # | Preuve | Ce qu'elle doit observer |
|---|---|---|
| P4-1 | Lots H et S | Tests : `createAdminUser` et les sept endpoints absents des exports ; classement de tous les `onRequest` ; refus d'un branchement sur l'identifiant du projet. Après déploiement : suppressions consignées dans les runs. Après H0 : 403 sur les deux projets, recontrôlé après chaque déploiement staging jusqu'à H1. |
| P4-2 | Promotion | Tests de refus PROMO-02/04 et PROD-03 (cas du P1 de l'étape 3, plus « staging a bougé entre `expand` et `contract` prod ») sur fixtures capturées ; séquence d'appels qui précède le refus ; aucun appel mutant. Step PROD-03 exercé sur staging. |
| P4-3 | Règlement | Tests par transition et par chemin de récupération, rouges avant et verts après ; refus de règlement si un événement manque, pour chaque producteur de livraisons d'échange ; refus d'une livraison d'échange sans `stockTransit` ; recette staging réglée par le chemin de production ; essai manuel du build `SANDBOX_UX=false`. |
| P4-4 | Configuration | Tests qui reproduisent l'effacement de `exchangeFee` et de `minWithdrawalMinor` avant correction ; refus d'une licence déjà portée ; migration refusée sur un document existant. |
| P4-5 | Outils de données | Tests sur émulateur : marche à blanc ; refus sans projet, sur mauvais projet, sur inventaire changé, sur chemin inconnu ; sous-collection sous un parent inexistant comptée et supprimée. Sorties consignées. |
| P4-6 | Infrastructure | P4, P6 côté prod, P7, P0b, P0c de l'étape 3 ; sortie de l'API environnement `production` ; permissions de création vérifiées. |
| P4-7 | Cycle staging | Cinq runs verts sur le SHA candidat, lancés et approuvés par André, première tentative, même empreinte Functions. **Limite écrite** : ce cycle n'exerce ni le code PROMO-02/04 (staging n'est jamais promu), ni la création de fonctions en prod. |
| P4-8 | Remise à zéro | Inventaire récursif figé, H0 prod vérifié, exports comptés, décompte récursif à zéro, contrôles DATA-01 consignés. |
| P4-9 | Prod | Runs `preflight`, `expand`, `contract`, `verify` prod verts (André, première tentative) ; `build-info.json` prod ; `system_config` relu = contenu figé ; REQ-4-SEC-05 ; REQ-4-SMOKE-01 ; nettoyage des comptes de test. |
| P4-10 | Revue | Revue d'architecte de chaque lot de code et des valeurs de REQ-4-CONF-05 ; constats traités par écrit. |

## 6. Décisions attendues d'André

| ID | Question | Recommandation |
|---|---|---|
| D21 | Lot H : appliquer H0 tout de suite sur staging **et** sur prod, et lancer H1 avant le gel ? | Oui pour les deux. **20/12 : André reporte le point** (« finissons d'abord la config de staging et production, on revient ensuite sur ce point »). Conséquence écrite : l'exposition reste ouverte sur les deux projets jusqu'à H0 ou H1 ; tout déploiement staging d'ici là republie la fonction. H0 prod reste obligatoire avant l'instantané, H1 avant le premier `expand` prod. |
| D22 | Emplacement de la preuve prod : (A) bucket pour les deux profils, (B) bucket pour la prod seule avec répétition en parallèle sur staging, (C) base Firestore nommée sous condition IAM ? | Vérifier d'abord (C) dans la documentation : c'est le seul qui ne change pas le code prouvé. À défaut, (B). (A) oblige à amender RECETTE-01/04 et à reprouver la recette. |
| D23 | Demandes de médicament pendant le pilote : désactiver en prod, ou corriger les deux ponts ? | Désactiver côté serveur et masquer dans l'app ; corriger après le pilote. Le prédicat en échec fermé de SETTLE-02 s'applique dans les deux cas. |
| D24 | Compte d'exécution dédié des Functions dès l'étape 4, ou défaut Google (Editor probable) accepté jusqu'à l'étape 6 ? | Dédié dès l'étape 4, staging compris (REQ-4-INFRA-02). Le rôle du compte prod est à constater d'abord (L4p). La forme exacte dans le code (nom commun aux deux projets) est à vérifier dans la documentation. |
| D25 | Ville du pilote : (A) une ville « madina » dans `system_config` ; (B) une ville « accra » avec un attribut de zone dès maintenant ? | (A) : aucun code de zone, le refus `cross_city` confine le commerce. Coût : une migration serveur plus tard (`cityCode` figé côté client, trois clés de ville coexistent). |
| D26 | Licence Ghana : licence obligatoire ? règle de format ? délai de grâce ? | Obligatoire ; règle tolérante du §2.7-33 ; vérification contre la liste 2026 du Council, à obtenir. Délai de grâce : à fixer. |
| D27 | Comptes admin prod : André seul en `super_admin`, plus un admin Ghana nommé ? | À fixer par André : qui, avec quelle adresse, quel rôle. Les créer avec L5 (aucun autre créateur après H1). |
| D28 | Frais non entiers | Dépend des prix SCS. |
| D29 | Abonnement pendant le pilote : prix GHS, ou gratuit ? | À fixer par André. |
| D30 | Remise à zéro : Auth entièrement vidé ; instantané sans preuve de restauration ? | Oui pour les deux, vu D17. |
| D31 | Coursier du pilote : un compte coursier unique pour SCS, opéré à la main par SCS dans l'app jusqu'à l'étape 7, ou attendre l'API ? | Compte unique opéré à la main. Il suppose l'accord de SCS. Ses gains s'accumulent dans son wallet ; le paiement réel de SCS relève des étapes 5 et 6. |
| D32 | Ouverture en étape 4 : inscription, licence et inventaire sans transactions, ou rien avant l'étape 6 ? | Ouvrir l'inscription et l'inventaire, sans annoncer les échanges. |
| D33 | Essai gratuit : vérifier les licences juste avant l'étape 6, ou allonger l'essai pour le pilote ? | Vérifier juste avant l'étape 6, sans code. Sinon l'essai de 30 jours s'épuise avant toute transaction possible. |

**Entrées attendues** : prix SCS par écrit (intrazone, aller-retour d'un échange) et accord de SCS pour opérer un compte ; carte numérique des zones si SCS l'a ; liste 2026 du Pharmacy Council ; identité de l'admin Ghana éventuel.

## 7. Doutes de l'auteur

- **B1** — L2 est le lot le plus risqué : il touche au règlement, donc à l'argent et au stock. Faire converger le chemin sandbox et le chemin prod sur un seul cœur peut casser la recette staging existante. Les chemins de récupération sont là où les défauts naîtront (REQ-4-SETTLE-03).
- **B2** — D22 : seule l'option (C) préserve le code de preuve déjà prouvé. Sa faisabilité n'est pas vérifiée.
- **B3** — La remise à zéro est une procédure humaine en Cloud Shell. Les gardes des scripts (projet, confirmation, empreinte d'inventaire) réduisent l'erreur, sans l'exclure.
- **B4** — Non vérifié : contenu de la prod ; liste et plateformes des fonctions prod ; Rules et Storage Rules prod ; rôles du compte d'exécution prod ; Identity Platform, applications web et secrets prod ; conditions IAM Firestore par base ; forme d'un compte d'exécution commun aux deux projets ; sort de l'accès public d'un service Cloud Run après un nouveau déploiement ; corps complet du webhook mobile money et de `createCourierUser`.
- **B5** — `createAdminUser` est public en prod depuis au moins mai. La remise à zéro efface les comptes, mais une trace d'abus doit être cherchée avant (H2), sinon elle disparaît avec les données. Sur staging, un compte indésirable fausserait les recettes et la configuration des villes.
- **B6** — D25 (A) simplifie le pilote et complique l'étape 7 : passer de « madina » à « accra + zone » touchera pharmacies, coursiers, propositions et livraisons.
- **B7** — Ouvrir l'inscription sans argent (D32) expose les pharmacies à des échecs si elles tentent d'échanger. L'information passe par le recrutement, pas par l'app.
- **B8** — Entre la remise à zéro et le premier `expand`, l'ancien code et l'ancienne app de mai tournent sur une base vide, avec les anciennes Rules (inconnues). Entre `expand` et `contract`, le nouveau code tourne avec ces mêmes Rules. Tout document créé dans ces fenêtres est vu par REQ-4-SEC-05 avant l'écriture de `system_config` ; il n'est pas empêché.
- **B9** — Les résiduels A9, A10 et A11 de l'étape 3 sont à réévaluer avant l'étape 6. Ils pèsent déjà sur l'approbation des déploiements prod de l'étape 4 : je propose de les accepter tels quels pour cette étape, sans argent réel.

## 8. Ordre d'exécution (après gel)

1. H0 et H2 (André) — reportés par André le 20/12 (D21). H0 prod au plus tard avant le point 4.
2. Runbook L4p écrit (doc) ; André exécute L4p ; P4 (`preflight` prod en lecture seule, qui donne l'inventaire des Functions), P6 prod, P7, P0b, P0c. André fige `allowedDeletions` prod d'après cet inventaire.
3. Lot L5 (outils de données) : revue, PR, fusion par André.
4. Remise à zéro (André, Cloud Shell) : inventaire récursif, liste des chemins figée, DATA-01 points 1-2, instantané, suppression, DATA-01 point 3.
5. Lots H1, S, L1 (ouverture comprise, REQ-4-OPEN-01), L2, L3, L4 : revue par lot, PR, fusion par André ; `deploy.yml` poussé par André.
6. Cycle staging de 5 phases sur le SHA candidat (P4-7).
7. Décompte de la prod (REQ-4-SEC-05) ; `preflight`, `expand`, `contract`, `verify` prod (André lance et approuve depuis GitHub Mobile).
8. DATA-01 point 4, écriture de `system_config`, création des admins (L5), DATA-01 point 5, audits REQ-4-CONF-04.
9. REQ-4-SMOKE-01, puis nettoyage des comptes de test.
10. Mise à jour de `CLAUDE.md`, `STAGING_WORKFLOW.md` §5 et des runbooks ; PR.

**Sortie de l'étape 4** : prod déployée au SHA promu, vierge sauf configuration et admins, échanges physiques réglables en production (prouvé sur staging), aucun mouvement d'argent possible, `createAdminUser` et les sept endpoints retirés des deux projets.

## Annexe A — Traitement des revues

### Revue v0 (20/12/2026, agent Claude) — « gelable après corrections »

Chaque affirmation reprise a été revérifiée dans le code avant correction.

| Constat | Traitement |
|---|---|
| Affirmation 1 : l'artefact `promotion-recette` ne porte pas de reçu | Accepté (`deploy.mjs:772-776`). §2.1-3 ; REQ-4-PROMO-02 réécrit |
| Affirmation 2 : aucun e-mail de réinitialisation ne part | Accepté. §2.2-11 corrigé |
| Affirmation 3 : `roles/editor` constaté sur staging, pas sur la prod | Accepté (runbook L4 §F, A2). §2.2-14, D24 |
| Affirmation 4 : le panneau écrit `system_config` sous les Rules | Accepté (`firestore.rules:479-481`, `migration_service.dart:218`). §2.6-27, CONF-03 résiduel, CONF-07 |
| Affirmation 5 : l'exposition couvre aussi les écritures directes permises par les Rules | Accepté. §2.2-9, H2 étendu |
| Affirmation 6 : mauvais renvoi au runbook pour les secrets | Accepté. §2.5-24 |
| MAJEUR 1 : sept endpoints retirés sur staging seulement | Accepté (`index.ts:125-130`, `unified-auth-functions.ts:6-10`). §2.2-12, lot S, SEC-01, DEL-01 |
| MAJEUR 2 : `topupIntent` crée un paiement en attente | Accepté (`index.ts:313-319`). §2.2-13, SEC-03 |
| MAJEUR 3 : PROMO-02 au `contract` prod | Accepté. REQ-4-PROMO-02 réécrit, cas « staging a bougé » tranché |
| MAJEUR 4 : preuve en bucket et amendement de RECETTE-01/04 | Accepté. REQ-4-PROOF-01 à trois options, D22 révisée |
| MAJEUR 5 : sous-collections sous parent inexistant | Accepté (`notifications.ts:29-38`). RESET-01/03, DATA-01, P4-5 |
| MAJEUR 6 : règlement sans `stockTransit` | Accepté (`completeExchangeDelivery.ts:426-427`, `requestProposalBridge.ts:677`). §2.3-16, SETTLE-02/04 |
| MAJEUR 7 : licences partagées par des succursales | **Rejeté, motif** : le relecteur n'avait pas les données. Les 3746 lignes ont été regroupées par licence : les 123 doublons ont nom et adresse identiques, aucune licence n'a deux adresses (§2.7-34). Garde-fou ajouté à CONF-06 pour la liste 2026 |
| MINEUR 1 : H0 prod avant l'instantané, décompte complet | Accepté. H0, RESET-02, SEC-05, DATA-01 |
| MINEUR 2 : inventaire des Functions plus tôt | Accepté. §8 point 2 |
| MINEUR 3 : « plus » ambigu | Accepté. « et non plus » |
| MINEUR 4 : création des admins de D27 | Accepté. L5, D27 |
| MINEUR 5 : effacement sur les devises | Accepté (`currency_option.dart:37-48`). §2.4-19, CONF-01 |
| MINEUR 6 : PROD-03 jamais répété, `deploy.yml` | Accepté. PROMO-01 (deux profils), L1 |
| MINEUR 7 : `UNSAFE_MIGRATION_REQUIRED` sans procédure | Accepté. REQ-4-DEL-02 |
| MINEUR 8 : permissions de création en prod | Accepté. REQ-4-INFRA-03 |
| MINEUR 9 : D24 touche staging | Accepté. REQ-4-INFRA-02, D24 |
| Réponse au doute 2 : ouvrir après la remise à zéro | Retenu. REQ-4-OPEN-01, §8 points 3 à 5 |
| Réponse au doute 8 : frais nuls | Retenu. CONF-02, PILOT-03, DATA-01 point 4 |
| Réponse au doute 9 : Storage Rules, domaines Auth | Retenu. INFRA-02, RESET-01 |
