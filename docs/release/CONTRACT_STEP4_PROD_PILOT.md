# Contrat — Étape 4 : sécurisation, remise à zéro et premier déploiement de la production (pilote Ghana, zone Madina)

- **Statut** : **PROJET v0.5 — 21/12/2026, rédigé par l'agent, NON FIGÉ.** **Toutes les décisions du §6 sont prises sauf D19 (à confirmer après la réponse de SCS)** ; restent à fournir par André : la date de fin de gratuité (D43), la confirmation de D44 et de la conduite sur valeur manquante de D43. Le gel reste à prononcer par André. Aucune ligne de code, aucune ressource GCP ou GitHub, aucune écriture sur `mediexchange` sans gel d'André **et** go explicite distinct du gel. Exception possible : le lot H (§3.1), sur go séparé d'André, à cause de l'exposition constatée le 20/12 (§2.2).
- **Historique** :
  - v0 (20/12) : premier projet. Revue d'architecte (agent Claude) : « gelable après corrections », 7 MAJEURS, 9 MINEURS, sans changement de structure.
  - v0.1 (20/12) : corrections de la revue ; traitement de chaque constat en annexe A ; report du lot H par André (D21).
  - v0.2 (20/12) : intégration de la proposition SCS du 02/12/2026 (grille, fonctionnement, exclusions) : D19 amendée (à confirmer), D28 tranchée par les faits, D31 remplacée par D35, nouvelles décisions D34 à D39, questions à SCS, doute B10. Les montants SCS ne sont pas reproduits ici (dépôt public, D39).
  - v0.3 (20/12) : réponses d'André : D21 (lot H lancé), D25 (B), D26, D27, D29, D32 (B, avec préchargement), D34, D35, D36 ; nouveaux lots Z (zones), A (annuaire préchargé), G (gratuité) et exigences du §4.9 ; écart sur le prix d'une course dans la zone (D19) ; décision D40 ; doutes B6 réécrit, B11, B12.
  - v0.4 (21/12) : faits du lot H réalisé (H0, H1, relèvement du plancher, suppression sur staging), résultats de H2 et vérification de la condition WIF en configuration ; nouvelle base et nouveau candidat (§2.1-7) ; état des comptes admin de la prod (§2.6-31) ; doutes B5 réécrit, B13, B14, B15. Aucune décision nouvelle d'André, aucune exigence modifiée.
  - v0.5 (21/12) : traitement de la revue d'architecte de la v0.4 (« gelable après corrections », 4 BLOQUANTS, 8 MAJEURS, 12 MINEURS ; annexe A). Corrections de texte et de références ; doute B15 retiré (il était faux) ; REQ-4-SEC-05, REQ-4-VERIFY-01, REQ-4-PROMO-01, REQ-4-CONF-03 et le point 2 du §8 réécrits ; amendements de l'étape 3 déclarés ; décisions D41 à D47 ouvertes au §6. Aucune décision prise à la place d'André.
  - v0.5 (suite, 21/12) : réponse d'André à D41 (option B, confirmation forcée par un admin, admin informé du retard) ; SETTLE-01, SETTLE-02 et SETTLE-03 réécrits ; trois précisions restent ouvertes (D41 au §6).
  - v0.5 (suite 2, 21/12) : précisions d'André sur D41 : délai d'une heure, information par les deux canaux, règlement dans la transaction de la dernière réception. Reste ouvert : le point de départ du délai.
  - v0.5 (suite 3, 21/12) : André confirme que l'heure court depuis l'enlèvement correspondant, valeur à adapter au besoin. D41 n'a plus de précision ouverte.
  - v0.5 (suite 4, 21/12) : réponses d'André à D22 (un bucket de preuve par projet, staging et prod identiques) et à D23 (corriger les deux ponts des demandes de médicament, pas de désactivation) ; REQ-4-PROOF-01 resserrée sur l'option (A) ; exigences du lot L4 écrites (§4.10) et preuve P4-12 ; doute B2 clos.
  - v0.5 (suite 5, 21/12) : réponses d'André à D24 (compte d'exécution dédié) et à D40 (option A, code d'invitation) ; REQ-4-SEC-04 et REQ-4-DIR-02 réécrites.
  - v0.5 (suite 6, 21/12) : réponses d'André à D42 (A), D43 (A), D44 (B), D45 (B), D46 (A), D47 (A) ; REQ-4-PROMO-01, REQ-4-FREE-01, REQ-4-ZONE-03, REQ-4-PILOT-02, REQ-4-SEC-05 et l'ordre du §8 mis à jour.
- **Base** : `main` @ `a4e509d6` (PR #22 lot H1, PR #23 plancher, PR #21 règles des agents).
- **Prolonge** : le contrat de l'étape 3 ([CONTRACT_STEP3_DEPLOY_GHA.md](CONTRACT_STEP3_DEPLOY_GHA.md), FIGÉ v3.6). Ses décisions D1 à D15 et ses exigences `REQ-3-*` restent en vigueur, sauf amendement écrit ici (§4.2, REQ-4-PROOF-01). **Amendements et dérogations déclarés** : REQ-4-PROOF-01 amende REQ-3-RECETTE-01/04 (D22 décidée le 21/12 : bucket pour les deux profils) ; REQ-4-PROMO-01 étend REQ-3-PROD-03 au profil staging ; REQ-4-PROMO-02 étend REQ-3-PROMO-02/04 à la phase `contract` de la prod ; H0 prod (20/12) est une mutation IAM hors de la liste fermée du §3.3 de l'étape 3, donc une dérogation à sa décision D5, faite sur décision d'André (D21) ; la seconde option de D24 lèverait REQ-3-IAM-03 et ne peut être retenue que comme amendement écrit. ADR-002 aussi.
- **Feuille de route** : 1 fusion ✅, 2 sécurité ADC ✅, 3 déploiement contrôlé (staging opérationnel, prod fermée), **4 ce contrat**, 5 facturation, 6 argent réel, 7 transporteur par API et frais par localité (les zones sont avancées à l'étape 4, lot Z).

## 1. Décisions d'André déjà prises

| ID | Décision | Date |
|---|---|---|
| D16 | Pilote financé, sur le projet de production `mediexchange`, pays Ghana. | 01/12 |
| D17 | Les données de production actuelles peuvent être effacées : on repart d'une base vierge, après instantané. | 01/12 |
| D18 | Le règlement des échanges physiques en production est un **prérequis** de cette étape. Le pilote ne s'ouvre pas en « achats seuls ». | 20/12 |
| D19 | Accra fonctionne avec un **transporteur central** (SCS), à prix fixes connus à l'acceptation de la transaction ; aucun devis par API. **Amendement proposé en v0.2, à confirmer par André** : la proposition SCS du 02/12/2026 ne distingue pas intrazone et interzone. Une course coûte un frais de **collecte** fixe par passage chez un vendeur, quel que soit le nombre d'articles, plus un frais de **dépôt** qui dépend de la **localité de destination**. L'origine n'entre pas dans le prix (§2.7-35). **Écart ouvert (v0.3)** : André comprend 40 GH₵ pour une course dans la même zone et 90 GH₵ entre deux zones ; le document écrit, pour une destination Madina, collecte 40 + dépôt 50 = 90, sans distinction de zone (« *Illustration for one separately chargeable pickup and one delivery* »). Les frais ne se figent pas avant une réponse écrite de SCS (question 0). | 20/12 |
| D20 | Le pilote est **limité à la zone Madina** de la carte SCS. | 20/12 |
| D21 | Lot H lancé : « autant clore le D21 tout de suite ». H0 par André (20/12). H1 par l'agent, fusionné par André (PR #22, `00c96915`), plancher relevé (PR #23), suppression sur staging le 21/12. H2 fait par l'agent, en lecture seule, sur go d'André (21/12). Détail au §3.1. | 20/12, 21/12 |
| D25 | Option (B) : une ville « accra » avec un attribut de **zone** dès maintenant. Toutes les zones SCS peuvent être déclarées ; seule Madina est ouverte pendant le pilote. | 20/12 |
| D26 | Licence **obligatoire** au Ghana. Vérification par l'admin contre la liste officielle. Prévoir plus tard une connexion à un registre officiel, ou une liste PDF de référence (lot A). | 20/12 |
| D27 | André : `super_admin` valable pour tous les pays. Un **admin pays** pour le Ghana, nommé par André (identité consignée hors dépôt). | 20/12 |
| D29 | Abonnement **gratuit** pendant le pilote. | 20/12 |
| D32 | Option (B) : inscription discrète dès l'étape 4, sans transaction ; les pharmacies sont **préchargées** depuis la liste du Pharmacy Council (lot A). Argent et courses SCS à l'étape 6. | 20/12 |
| D34 | Frais fondés sur la grille SCS, **tarif Madina** pour tout le pilote : un seul frais, au niveau de la ville. Montant sous réserve de l'écart du D19 (question 0 à SCS). | 20/12 |
| D35 | Le coursier du pilote est SCS ; **le coursier fait avancer les statuts** ; **la réception est confirmée par la pharmacie destinataire**. Suppose que SCS accepte d'utiliser l'app (question 6 à SCS) ; à défaut, un opérateur de MedOak reporte les statuts. | 20/12 |
| D41 | Règlement d'un échange : les **enlèvements** sont écrits par le compte coursier, les **réceptions** par la pharmacie destinataire. Si une pharmacie ne confirme pas dans les temps, **un admin est informé** et **l'admin confirme** à sa place. Pas de confirmation automatique. Délai : **1 heure à compter de l'enlèvement correspondant**, à adapter au besoin par la suite. Information de l'admin par **les deux canaux** (back-office et e-mail). Le règlement se fait **dans la même transaction que la dernière réception**. | 21/12 |
| D22 | Preuve de recette : **un bucket par projet**, un pour staging et un pour la prod, même mécanisme des deux côtés. Principe posé par André : **staging est une copie de la prod**. | 21/12 |
| D23 | Demandes de médicament : **corriger les deux ponts**, pas de désactivation. Le pilote se fait avec toutes les fonctions en état de marche. | 21/12 |
| D24 | Compte d'exécution des Functions **dédié** dès l'étape 4, sur staging et sur la prod. | 21/12 |
| D40 | Option (A) : rattachement à l'annuaire par **code d'invitation** à usage unique, remis par l'admin pays ; inscription sans code refusée au Ghana pendant le pilote. | 21/12 |
| D42 | Le job `gate` refuse toute relance d'un run (`GITHUB_RUN_ATTEMPT` ≠ 1), en plus de la condition WIF. Amendement de `deploy.yml`, poussé par André. | **Décidée le 21/12 → §1** : oui (A). Recommandation d'origine : 21/12 |
| D43 | Gratuité : **date de fin par pays**, la même pour toutes les pharmacies du pays. La date elle-même reste à donner. | **Décidée le 21/12 → §1** : date de fin par pays (A). **À confirmer** : refus si la valeur manque (recommandation de l'agent, André a répondu « A » sans le préciser). **À fournir** : la date. Recommandation d'origine : 21/12 |
| D44 | Garde de zone : **seulement pour les villes qui déclarent des zones** (option B). | **Décidée le 21/12 → §1** : (B), seulement les villes qui déclarent des zones. L'agent avait proposé (A) le 21/12 au nom du principe de D22 ; André retient (B). **À confirmer**, la réponse ayant été donnée groupée avec D45. Recommandation d'origine : 21/12 |
| D45 | Coursier : compte **inactif par défaut**, activé par un admin (option B). | **Décidée le 21/12 → §1** : (B). Recommandation d'origine : 21/12 |
| D46 | Remise à zéro de la prod **juste avant l'ouverture**, après les autres lots (option A). | **Décidée le 21/12 → §1** : (A). Recommandation d'origine : 21/12 |
| D47 | Comptes de test du contrôle final : **deux lignes d'annuaire factices nommées**, chargées puis supprimées par l'outil de L5 ; aucune exemption dans le code (option A). | **Décidée le 21/12 → §1** : (A). Recommandation d'origine : 21/12 |
| D36 | Le pilote ne traite que la zone Madina, au tarif Madina (sous réserve de la question 1 à SCS). | 20/12 |

## 2. État constaté (vérifié dans le code le 20/12/2026, sauf mention ; références `fichier:ligne` recontrôlées sur `a4e509d6` par la revue du 21/12)

### 2.1 Circuit de déploiement
1. La prod est fermée par deux verrous indépendants :
   - `remotePhasesEnabled: false` dans le profil prod (`scripts/deployProfiles.mjs:182`) ;
   - `checkPromotionImplemented` refuse tout `expand` d'un profil qui exige une promotion (`PROMOTION_CHECK_NOT_IMPLEMENTED`, `scripts/deployChecks.mjs:160-176`), car REQ-3-PROMO-02/04 et REQ-3-PROD-03 ne sont pas codés.
2. Le profil prod n'a pas d'emplacement de preuve (`proofDocId: null`, `deployProfiles.mjs:161`). La phase `contract` exige, pour **tout** profil, le reçu de recette du SHA, relu dans Firestore (`DEMO_RECETTE_MISSING`, `scripts/deploy.mjs:590`). La prod n'a pas de recette (`recette: null`).
3. L'artefact `promotion-<phase>.json` ne contient que `{project, profile, phase, sha, functionsArtifactHash, at}` (`deploy.mjs:772-776`). Il ne porte **aucun** reçu de recette.
4. `allowedDeletions` prod est vide (`deployProfiles.mjs:170`).
5. Restent ouverts de l'étape 3 (§8, points 5 et 6) : L4 prod (mutations IAM du §3.3 : pool WIF, compte `deployer-ci@mediexchange`, liaison, rôles), preuves P4, P6 côté prod, P7, P0b, P0c.
6. Le code de PROMO-02/04 ne s'exécute jamais sur staging (`promotionRequired: false`). Sa première exécution réelle aura lieu en prod ; d'ici là, seules les fixtures de P1 le couvrent.
7. Candidat de promotion à ce jour : `419f11b9`, cycle staging complet le 20/12 (runs #13 à #17). Il ne contiendra aucun des lots de ce contrat : un nouveau cycle staging sera nécessaire. **Mise à jour v0.4** : `a4e509d6` a fait un cycle staging complet le 21/12 (runs #18, #20, #21, #22, #23, tous lancés et approuvés par André, première tentative, même empreinte Functions aux cinq phases). Il contient H1 et le plancher `00c96915`, aucun autre lot de ce contrat : il ne sera pas non plus le SHA promu. Le run #19 (premier lancement d'`expand`) est resté en file d'attente, s'est réveillé seul, puis a été annulé par André avant toute approbation : il n'a rien écrit (B14).

### 2.2 Sécurité — exposition constatée le 20/12/2026
8. **Jusqu'à H1 (`00c96915`), `createAdminUser` créait un `super_admin` sans authentification.** Ce code n'existe plus dans `main` ; il reste déployé en prod, accès public retiré (point 10). Les références qui suivent se lisent dans l'arbre d'avant H1 (`git show 2af03401^:<fichier>`). Endpoint HTTP public (`functions/src/auth/unified-auth-functions.ts:348`) ; la vérification était un `TODO` commenté (l.367-372). Un POST anonyme portant e-mail, mot de passe, nom et `"role": "super_admin"` crée un utilisateur Auth et un document `admins/{uid}` avec `role: "super_admin"`, `isActive: true`, `permissions: ["all"]` (`functions/src/shared/auth/unified-auth-service.ts`, `createAdminUser` et `getCollectionName` → `admins`).
9. Ce document ouvre :
   - les callables d'administration : `upsertCity.ts:101`, `setPharmacyActive.ts:47`, `setCourierActive.ts:47`, `setCountryLicenseConfig.ts:183`, `adminVerifyPharmacyLicense.ts:79`, `backfillLicenseGracePeriod.ts:61`, `requestPlatformPayout.ts:72`, `resolvePlatformPayout.ts:74` ;
   - **par les Rules, l'écriture directe** de `system_config/{docId}` (`firestore.rules:479-481` : frais, `licenseRequired`, opérateurs mobile money), la création de `deliveries` (l.437), les plans (l.71) et une suppression (l.140) ;
   - **la lecture** de collections réservées (l.45, 58, 64, 372, 404 : paiements et abonnements, inventaires, propositions). Un compte créé par l'endpoint pouvait donc lire des données, ce qui pèse sur B5.
10. **Exposé sur les deux projets.** Un GET sans contenu, le 20/12 vers 15 h (heure du poste), renvoie `405 {"success":false,"error":"Method not allowed. Use POST."}` sur `mediexchange-staging` **et** sur `mediexchange`. C'est la réponse du code de la fonction : l'accès public est ouvert. La prod tourne sur du code antérieur ; la réponse identique laisse penser qu'il s'agit du même code (non prouvé). **État au 21/12** : sur staging la fonction est supprimée (404 anonyme sur ses trois adresses, témoin `health` à 200) ; sur la prod elle est toujours déployée, accès public retiré par H0 (403).
11. Aucune application n'appelle cet endpoint. Le panneau d'administration crée les admins par écriture client dans `admins` (`admin_panel/lib/services/admin_auth_service.dart:114-158`), que les Rules refusent (`firestore.rules:83`). L'écran de connexion admin affiche en production un bouton « Create Test Admin (Dev Only) » (`admin_panel/lib/screens/admin_login_screen.dart:47-57`, `:314`) : il crée le compte Auth `admin@mediexchange.com`, connecte le navigateur sous ce compte, puis échoue sur l'écriture `admins`. Aucun e-mail ne part (l'envoi suit l'écriture refusée).
12. **Sept endpoints HTTP sont retirés sur staging seulement.** Ils renvoient 410 quand le projet est `mediexchange-staging`, et s'exécutent normalement sur tout autre projet, donc en prod avec le même SHA :
    - `retireLegacyOnStaging` (`functions/src/index.ts:125-130`) : `topupIntent` (l.246), `momoWebhook` (l.440), `orangeWebhook` (l.474), `createExchangeHold` (l.508), `exchangeCapture` (l.659) ;
    - `retireTerritorylessRegistrationOnStaging` (`unified-auth-functions.ts:6-10`) : `createPharmacyUser`, `createCourierUser`. Publics et sans authentification, ils créent des comptes sans ville, hors de `createPharmacyRegistration`.

    Le cycle staging n'exerce donc jamais leur comportement prod.
13. `topupIntent` écrit un document `payments` en `pending` sans aucun appel au fournisseur (`index.ts:312-318`). Le webhook correspondant règle un paiement d'après son identifiant (lecture de la revue, corps complet non relu).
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
31. Contenu actuel de la prod : **non inventorié.** Connu au 20/12 : 3 admins réputés désactivés dans Auth le 03/12 (précisé plus bas : 2 comptes désactivés, le troisième absent) ; dernière connexion Auth le 20/07/2026 ; Functions sur du code de mai (42 fonctions à l'époque). **Lu le 21/12 (H2)** : la collection `admins` de la prod contient 3 documents. Deux ont un compte Auth désactivé. Le troisième (`admin@mediexchange.com`, `super_admin`, créé le 02/09/2025 par le bouton du §2.2-11) n'a plus de compte Auth. Aucun admin de la prod ne peut donc se connecter aujourd'hui ; la remise à zéro puis L5 recréent les comptes de D27. Les Rules déployées en prod datent du 19/04/2026 ; leur bloc `admins` refuse toute écriture client, comme celui de `main`.

### 2.7 Données du pilote (hors dépôt)
32. Liste du Pharmacy Council « in good standing 2024 » : 3745 pharmacies ; 205 distinctes dont l'adresse cite un quartier de la zone Madina de SCS. Extraction conservée hors dépôt (dépôt public). La liste date de 2024 : le statut se renouvelle chaque année.
33. Format des licences : la règle `^PC/[A-Z]{2,3}/[A-Z]{1,2}/[0-9]{3,5}[A-Z]?$` couvre les 3745 numéros. La règle stricte (région connue, type connu, 5 chiffres ou 4 chiffres + lettre) en couvre 3740 ; les 5 autres ressemblent à des coquilles de la liste.
34. Licences en double : les 3746 lignes ont été regroupées par numéro de licence normalisé. Les 123 numéros présents deux fois le sont avec un nom **et** une adresse identiques ; **aucun** numéro n'apparaît avec deux adresses ou deux noms différents. Les succursales d'une même chaîne ont chacune leur licence (Ernest Chemists : 45 au niveau national). Ce résultat vaut pour la liste 2024 ; il sera refait sur la liste 2026.
35. Grille SCS : proposition du 02/12/2026 adressée à MedOak Technologies Ltd, qui reprend l'« Accra Delivery Price List 2026 » (bureau de Weija) pour le pilote de janvier 2027. La proposition se dit non contraignante tant que l'accord de collaboration n'est pas signé. Document conservé hors dépôt. Contenu, pour la zone Madina :
    - collecte : un montant unique par passage chez un vendeur, quel que soit le nombre d'articles ;
    - dépôt : deux montants, l'un pour Madina, Haatso, Adenta et Oyarifa, l'autre, plus élevé, pour Adenta Frafraha et Oyibi ;
    - les sept autres localités de la zone (Kisseman, Westland, Old Ashongman, Pantang, Abokobi, Ashiyie, Amrahia) **ne sont pas tarifées** : SCS les chiffre au cas par cas, avant la course ;
    - tous les montants sont des cédis entiers ; les taxes sont « à confirmer » ;
    - retours, livraisons infructueuses, attente et manutention spéciale sont facturés à part, montants non fixés ;
    - aucun tarif d'aller-retour : un échange physique, qui fait deux trajets (A vers B, puis B vers A), coûte a priori deux collectes et deux dépôts.
36. Croisement de la grille avec la liste du §2.7-32, d'après le texte des adresses (approximatif) : sur 205 pharmacies, 138 sont dans une localité au premier tarif de dépôt et 14 au second ; 45 sont dans une localité non tarifée (Abokobi 13, Amrahia 8, Pantang 8, Kisseman 5, Ashiyie 4, Old Ashongman 4, plus 3 adresses qui citent deux localités non tarifées) ; 8 adresses citent à la fois une localité tarifée et une non tarifée.
37. Fonctionnement prévu par la proposition SCS : NoWasteMed transmet chaque course à SCS (API à évaluer, transmission manuelle convenue en attendant) ; SCS opère sur sa propre plateforme et la proposition ne prévoit **pas** que ses livreurs utilisent l'app ; le destinataire accuse réception ; MedOak règle SCS **chaque semaine** (mobile money ou virement), sur relevé de SCS. Exclus du service standard sauf accord écrit : chaîne du froid, médicaments contrôlés, injectables. SCS ne certifie ni la qualité ni la péremption des produits. Calendrier de SCS : confirmations en décembre 2026, lancement en janvier 2027, date exacte à convenir.
38. Frais dans le code : `resolveCourierFee` donne **un seul** frais par ville et par type de transaction. Achat : `deliveryFee`. Échange : `exchangeFee`, à défaut `deliveryFee × 1.2`. À défaut des deux : 12 % du prix (`functions/src/lib/exchangePipeline.ts:615-643`). La pharmacie ne porte aucun attribut de localité : faire dépendre le frais de la destination demande du code. Côté produits, aucun filtre serveur sur la chaîne du froid, les médicaments contrôlés ou les injectables ; seul existe un champ client `coldChainRequired`, toujours `false` à la création (`pharmapp_unified/lib/models/medicine.dart:489`, `pharmapp_unified/lib/screens/pharmacy/inventory/create_custom_medicine_screen.dart:391`).

## 3. Périmètre

### 3.1 Lots

- **H — Fermeture de `createAdminUser` (urgent ; reporté puis lancé par André le 20/12, D21).**
  - **H0, par André, sans code** : retirer l'accès public au service Cloud Run `createadminuser` dans les deux projets. Réversible. **Méthode vérifiée le 20/12 sur staging** : dans Cloud Shell, `gcloud run services remove-iam-policy-binding createadminuser --region=europe-west1 --project=<projet> --member=allUsers --role=roles/run.invoker`, puis contrôle d'un GET anonyme sur les trois adresses du service (`cloudfunctions.net` et deux `run.app`) : 403 attendu. La console (Sécurité → « Exiger l'authentification », puis « Supprimer l'accès de allUsers ») a laissé le droit `allUsers` en place : 405 pendant plus de 20 minutes. Avant le retrait, `allUsers` avait `roles/run.invoker` dans les deux projets (capture `get-iam-policy`). Fermé le 20/12 : staging à 22:32 UTC, prod à 22:39 UTC (403). Sur la prod, c'est une mutation IAM hors de la liste fermée du §3.3 de l'étape 3. **H0 prod est obligatoire avant l'instantané** (REQ-4-RESET-02), même si H reste reporté.
  - **H1, code** : l'export `createAdminUser` est retiré de `functions/src/index.ts`, avec son gestionnaire HTTP et la méthode de service qui créait l'admin. `allowedDeletions` du profil **staging** reçoit `createAdminUser` ; la prod le reçoit avec la liste de REQ-4-DEL-01 (REQ-3-DEL-03 impose une liste prod vide en étape 3). La procédure de retour arrière staging saute les Functions supprimées. Première exécution réelle du chemin de suppression du circuit. **Ordre proposé (2e revue H1)** : fusion de H1, puis PR qui relève `MIN_DEPLOYER_SHA` au commit de fusion de H1 (et fait refuser par le job `gate` toute relance d'une exécution, `GITHUB_RUN_ATTEMPT` ≠ 1, car une relance relit l'ancien plancher), puis seulement le premier `expand` staging qui supprime. Motif : une Function supprimée puis recréée par un ancien SHA redevient publique (création = `invoker` public par défaut), alors qu'une mise à jour ne touche pas l'IAM. Aucun lancement de `deploy.yml` entre les deux fusions. **Réalisé** : H1 fusionné le 20/12 (PR #22, `00c96915`) ; plancher relevé à `00c96915` (PR #23, `17a808e6`), sans le refus des relances dans `gate`, qui toucherait `deploy.yml` et reste à décider (B13) ; aucun lancement entre les deux fusions ; `expand` staging du 21/12 (run #20) : « deleted createAdminUser », première suppression réelle par le circuit. Reste la suppression en prod, par REQ-4-DEL-01.
  - **H2, recherche de traces, avant la remise à zéro, par André ou sur son go par l'agent en lecture seule** : documents `admins` et comptes Auth inconnus ; modifications de `system_config` (`updatedByAdminId`, `updatedAt`) par un compte inconnu ; journaux Cloud Run des POST vers `createadminuser` sur 30 jours. Dans les deux projets. Empreinte d'un compte créé par l'endpoint : `permissions` = `["all"]` ou `["basic"]`, champ `fullName` (pas `displayName`), `subscriptionStatus: "pendingPayment"`, et probablement un document `wallets/{uid}`. Les GET/HEAD anonymes du 20/12 viennent de l'agent. **Compte inconnu trouvé** : supprimer `admins/{uid}`, puis `wallets/{uid}` et le compte Auth ; `isActive: false` ne suffit pas, la règle `isSuperAdmin` ne lit que `role` et deux callables (`adminVerifyPharmacyLicense`, `backfillLicenseGracePeriod`) ne lisent pas `isActive`.
    - **Résultat (21/12, agent, lecture seule, sur go d'André)**. Journaux : la rétention est de 30 jours, rien n'est lisible avant le 21/11 environ. Sur cette fenêtre, aucun POST vers `createadminuser` dans les deux projets, et aucune ligne applicative de création. Prod : 15 requêtes, toutes GET ou HEAD, refusées (405, puis 403 après H0) ; 11 viennent de l'agent, 4 de quatre adresses tierces (consignées hors dépôt), dont deux le 18/12, avant la première sonde de l'agent. Ces adresses n'ont visé aucune autre fonction, hors `health`. Leur origine n'est pas établie ; le dépôt est public, l'adresse de l'endpoint se déduit du code. Staging : 37 requêtes, toutes de l'agent.
    - Traces durables : en prod, aucun des 3 documents `admins` ne porte l'empreinte de l'endpoint et aucun `wallets` n'a `userType: "admin"`. Sur staging, un document `admins` du 21/07/2026 porte l'empreinte : créé par l'endpoint, vraisemblablement par l'équipe (à confirmer par André). Les modifications de `system_config` par un compte inconnu n'ont **pas** été cherchées. **H2 n'est donc pas clos** : cette recherche reste à faire avant la remise à zéro, ou dans l'export.
    - **Identité utilisée** : `gcloud` sur le poste, sous le compte Google d'André, en lecture seule (journaux, documents `admins`, comptes Auth des admins, Rules déployées, configuration WIF). REQ-4-RESET-04 interdit le poste pour les scripts de données ; cette lecture de la prod depuis le poste est à valider ou à interdire par André pour la suite.
    - **Limite** : un compte créé par l'endpoint puis supprimé avant le 21/11 ne laisse aucune trace vérifiable.
- **S — Surface HTTP prod** (REQ-4-SEC-01) : les sept endpoints du §2.2-12 sont retirés de `main` et ajoutés à `allowedDeletions` des deux profils ; le bouton « Create Test Admin » est retiré du panneau (REQ-4-SEC-02).
- **L1 — Promotion et ouverture de la prod dans le circuit.**
  - Implémenter REQ-3-PROMO-02/04 et REQ-3-PROD-03, sans les assouplir.
  - Emplacement de la preuve prod (D22, REQ-4-PROOF-01).
  - Comportement de `contract` prod (REQ-4-PROMO-02).
  - Liste `allowedDeletions` prod tirée de l'inventaire (REQ-4-DEL-01).
  - Ouverture de la prod (REQ-4-OPEN-01).
  - `verify` conforme à REQ-3-RECETTE-03 : identité du build servi (REQ-4-VERIFY-01).
  - PROD-03 impose un step dédié dans `deploy.yml` : ce fichier est poussé par André (D13).
- **L2 — Règlement des échanges physiques en production** (REQ-4-SETTLE-*).
- **L3 — Correctifs de configuration** : `upsertCity` et `upsertCurrency` (REQ-4-CONF-01), précision des frais (REQ-4-CONF-02), unicité de la licence (REQ-4-CONF-06), garde sur la migration de configuration (REQ-4-CONF-07).
- **L4 — Demandes de médicament : correction des deux ponts** (D23, décidée le 21/12) : le pont achat et le pont échange sont alignés sur les propositions directes (REQ-4-MREQ-*, §4.10). Le pont échange dépend de L2 : il est livré avec lui ou après lui.
- **L4p — Infrastructure prod**, par André depuis Cloud Shell, selon un runbook à écrire sur le modèle de `L4_STAGING_RUNBOOK.md` (REQ-4-INFRA-*).
- **L5 — Outils de données prod**, scripts relus, exécutés par André depuis Cloud Shell : inventaire en lecture seule, instantané, remise à zéro nominative, écriture de `system_config`, création des comptes admin (REQ-4-RESET-*, REQ-4-CONF-03, REQ-4-SEC-05). Fusionné **avant** les autres lots de code (§8).
- **L6 — Paramètres du pilote** : licence Ghana, ville du pilote, frais (D34), compte coursier SCS (D35), pharmacies admises (D36), comptes admin, calendrier d'ouverture (D38) (REQ-4-PILOT-*).
- **Z — Zones** (D25 B) : zones de la ville dans `system_config`, zone portée par chaque pharmacie et non modifiable par le client, garde serveur qui confine les transactions aux zones ouvertes (REQ-4-ZONE-*).
- **A — Annuaire préchargé** (D32, D26, D40) : liste du Pharmacy Council chargée hors dépôt dans une collection réservée aux admins ; rattachement d'une inscription à sa ligne (REQ-4-DIR-*).
- **G — Gratuité du pilote** (D29) : durée de l'essai fixée par la configuration du pays au lieu des 30 jours codés en dur (REQ-4-FREE-01).
- **L7 — Cycle complet** : cycle staging de 5 phases sur le SHA candidat, puis `preflight`, `expand`, `contract`, `verify` prod, puis contrôle manuel prod sans argent.

### 3.2 Hors périmètre
- Argent réel : clé Paystack live, versements, retraits réels (étape 6).
- Facturation, dont la facture à l'acheteur demandée par l'Ordre (étape 5).
- API du transporteur et frais selon la localité de destination (étape 7). Les zones sont dans le périmètre (lot Z, D25) ; les frais restent au niveau de la ville (D34, REQ-4-ZONE-04). La grille SCS ne connaît pas d'interzone (§2.7-35).
- Connexion automatique à un registre officiel des licences (D26) : lot séparé, si un tel registre est interrogeable. Non vérifié : qui le tient (les numéros PC/… sont délivrés par le Pharmacy Council ; la FDA du Ghana enregistre plutôt les produits) et s'il existe une interface.
- Frais par zone ou par localité de destination (étape 7).
- Gestion d'un groupe à plusieurs succursales sous un même compte.
- Applications mobiles natives.

## 4. Exigences

### 4.1 Sécurité
- `REQ-4-SEC-01` — Aucun endpoint public ne crée ou n'élève un compte sans authentification et autorisation vérifiées côté serveur. `createAdminUser` (H1) et les sept endpoints du §2.2-12 (S) sont supprimés des deux projets. Le rapport du lot S classe **chaque** export `onRequest` restant : authentification exigée, webhook signé, ou public assumé avec motif. Un test échoue :
  - si un nouvel export HTTP apparaît sans être classé ;
  - si un gestionnaire HTTP change de comportement selon l'identifiant du projet (hors garde sandbox `sandboxGate`).
- `REQ-4-SEC-02` — Le bouton « Create Test Admin (Dev Only) » et sa méthode sont retirés du panneau d'administration.
- `REQ-4-SEC-03` — **Secrets inertes jusqu'à l'étape 6.** Les six secrets existent dans Secret Manager prod avec des valeurs aléatoires : jamais une clé de test Paystack, jamais une clé sandbox MTN. Preuve : après un appel à **chaque** point d'entrée de recharge exporté, aucun document `payments` n'existe ; un webhook est rejeté.
- `REQ-4-SEC-04` — Compte d'exécution des Functions (D24, décidée le 21/12) : un compte dédié, de même nom et de mêmes rôles dans les deux projets, sans `roles/editor` ni `roles/owner` ; la liste de ses rôles est écrite dans le runbook L4p avant sa création, et relue après. Toutes les Functions tournent sous ce compte ; un test sur les options de déploiement refuse une Function qui ne le déclare pas. Staging bascule en premier et la recette y est reprouvée par un cycle complet. La forme exacte dans le code reste à vérifier dans la documentation officielle. **Résiduel écrit** : tant que le compte de déploiement a `actAs` sur un compte d'exécution qui porte Editor (ou sur `@appspot`, écart de REQ-3-IAM-03), il peut lire les données en déployant du code ; REQ-4-PROOF-01 ne borne que ses droits directs.
- `REQ-4-SEC-05` — Trois décomptes de la prod, faits par André en Cloud Shell avec l'outil d'inventaire de L5, chacun consigné :
  1. **avant l'écriture de `system_config`** : zéro compte Auth, zéro document (rien n'est apparu depuis la suppression) ;
  2. **après la création des admins** : les comptes Auth sont exactement André en `super_admin` et ceux de D27, et les seuls documents sont `system_config`, les documents `admins` attendus et l'annuaire ;
  3. **après le nettoyage de REQ-4-SMOKE-01** : même état qu'au point 2.

  Observable : la liste des UID et des adresses Auth comparée à une liste attendue tenue hors dépôt, et le décompte récursif par chemin (REQ-4-RESET-03). **Écart trouvé** (D46) : arrêt ; nouvel inventaire récursif, nouvelle liste figée par André, suppression nominative par l'outil de L5, puis nouveau décompte. Aucune suppression hors liste.

### 4.2 Circuit et promotion
- `REQ-4-PROMO-03` — (D42) Le job `gate` de `deploy.yml` refuse tout run dont `GITHUB_RUN_ATTEMPT` est différent de 1, avant toute authentification, pour les deux profils. La condition WIF `run_attempt == '1'` reste en place : deux barrières indépendantes. Amendement de `deploy.yml` poussé par André ; test du script de garde sur les valeurs 1, 2 et absente. La barrière n'est pas éprouvée par une relance réelle d'un run de déploiement, que le mode opératoire interdit.
- `REQ-4-PROMO-01` — REQ-3-PROMO-02/04 et REQ-3-PROD-03 sont implémentés tels qu'écrits à l'étape 3. Les réponses de l'API GitHub utilisées par les tests sont des fixtures capturées sur de vrais runs (règle P1 de l'étape 3). PROD-03 s'applique aux deux profils, pour que staging répète le step dédié. Les fixtures incluent le cas d'un run resté en file d'attente, réveillé plus tard puis annulé (run #19 du 21/12, B14), placé avant et après le cycle candidat. Non vérifié : si GitHub recalcule `run_started_at` à la sortie de file.
- `REQ-4-PROMO-02` — Pour la prod, `contract` n'exige pas de reçu de recette prod. Il **rejoue le contrôle PROMO-02/04 complet** pour le SHA. Le run staging `contract` vert de ce SHA, que PROMO-02 exige, a lui-même relu le reçu de recette dans Firestore : c'est lui qui tient lieu de reçu. Aucun interrupteur par profil ne permet de sauter ce contrôle.
  - **Staging qui bouge entre `expand` et `contract` prod** : le `contract` prod est refusé. La prod garde alors les nouvelles Functions avec les anciennes Rules. Sortie : refaire le cycle staging complet du même SHA, puis relancer `contract` prod. Mode opératoire : aucun `expand` staging entre un `expand` prod et le `contract` prod qui le suit.
- `REQ-4-PROOF-01` — **Amende REQ-3-RECETTE-01/04** (D22 décidée le 21/12 : option (A), les options (B) et (C) ci-dessous sont écartées et gardées pour mémoire). Un bucket de preuve par projet, de même configuration (versionnement, accès, rétention), créé en L4p ; le code de preuve est le même pour les deux profils, seul le nom du bucket change ; la recette staging est reprouvée par un cycle complet après la bascule. Le compte de déploiement prod n'a aucun droit IAM direct de lecture sur les données métier (wallets, ledger, pharmacies). Selon D22 :
  - (A) bucket pour les deux profils : amendement écrit de RECETTE-01/04 (qui disent « Firestore »), et tests d'équivalence sur la fraîcheur du reçu, l'effacement du reçu par un nouvel `expand`, les points de reprise, et une écriture conditionnelle par génération d'objet ;
  - (B) bucket pour la prod seule : staging inchangé, et le chemin bucket répété sur staging par une écriture puis une relecture en parallèle, comparées à la preuve Firestore ;
  - (C) base Firestore nommée pour la preuve prod, sous condition IAM : même code que staging, seul le nom de base change. Faisabilité à vérifier dans la documentation officielle.
- `REQ-4-DEL-01` — `allowedDeletions` prod = liste nominative des fonctions présentes en prod et absentes de `main`, figée par André après l'inventaire du point 2 du §8 et intégrée au code du point 4. Elle contient au moins `createAdminUser` et les sept endpoints du §2.2-12.
- `REQ-4-DEL-02` — Si l'inventaire montre une fonction de `main` sous une autre plateforme, une autre région ou un autre déclencheur (`UNSAFE_MIGRATION_REQUIRED`, REQ-3-DEL-02), l'étape s'arrête. André décide par écrit de la sortie. Supprimer toutes les fonctions n'est pas une sortie : `expand` refuse alors faute d'instantané complet.
- `REQ-4-OPEN-01` — L'ouverture de la prod est une seule modification relue : retrait de `PROMOTION_CHECK_NOT_IMPLEMENTED` et `remotePhasesEnabled: true`, avec L1 prouvé par tests. Elle est fusionnée **après** la remise à zéro de la prod (§8 point 5) et avant le cycle staging du SHA candidat ; c'est la dernière fusion de code (D46). La fenêtre « circuit ouvert sur une prod non remise à zéro » n'existe donc pas.

### 4.3 Règlement des échanges physiques
- **D41 tranchée le 21/12 (§1)** : SETTLE-01, SETTLE-02 et SETTLE-03 sont réécrits ci-dessous, événement par événement. L'heure court depuis l'enlèvement correspondant : enlèvement de l'aller pour la réception de l'aller, enlèvement du retour pour la livraison du retour. L'envoi d'e-mail n'existe pas dans `functions/` aujourd'hui (aucune dépendance ni appel d'envoi, contrôlé le 21/12) : c'est un ajout de L2, avec son fournisseur et son secret à déclarer en L3.
- `REQ-4-SETTLE-01` — Quatre événements canoniques, écrits par un callable de production : enlèvement de l'aller (existe déjà), réception de l'aller, enlèvement du retour, livraison du retour. Auteur de chaque événement (D41) : les deux enlèvements sont réservés au coursier assigné ; la réception de l'aller est réservée à la pharmacie qui reçoit l'aller, la livraison du retour à la pharmacie qui reçoit le retour ; un admin du pays peut écrire une réception à la place de la pharmacie, et l'événement porte alors l'identité de l'admin et la mention de confirmation forcée. Le coursier ne peut écrire aucune réception. Chaque événement est ordonné, transactionnel et idempotent. Aucun des trois premiers ne déplace d'argent ni de stock. Le règlement final, inchangé dans ses effets, s'exécute dans la **même transaction** que la livraison du retour (D41) : soit la réception et le règlement sont écrits ensemble, soit aucun des deux. Les valeurs de `delivery.status` pendant le retour restent compatibles avec la précondition du règlement (`picked_up` ou `in_transit`, `completeExchangeDelivery.ts:394-396`), ou celle-ci est modifiée et testée.
- `REQ-4-SETTLE-02` — La condition de règlement lit des champs canoniques, **et non plus** `sandboxJourney`. Elle est en **échec fermé** : toute livraison liée à une proposition de type échange sans `stockTransit` v1 est refusée au règlement, avec un test par producteur de livraisons. L'aide sandbox de staging écrit les **mêmes** champs par le **même** cœur de transition ; l'API du transporteur (étape 7) devra appeler ce cœur. L'autorisation est vérifiée dans le cœur, par événement, selon SETTLE-01 (coursier assigné, pharmacie destinataire ou admin du pays) ; le mode où acheteur ou vendeur joue le coursier reste limité au sandbox, explicitement.
- `REQ-4-SETTLE-03` — **Chemins de récupération spécifiés et testés en premier** :
  - coursier qui abandonne ou est réassigné en cours de route ;
  - annulation après l'enlèvement de l'aller ;
  - lot aller livré mais retour jamais enlevé ;
  - pharmacie qui ne confirme pas une réception dans le délai d'**une heure** (D41 ; valeur lue dans la configuration, REQ-4-CONF-03) : un admin du pays est informé par les deux canaux, notification dans le back-office et e-mail, et lui seul peut confirmer à sa place ; aucune confirmation automatique ; un test prouve que l'information part à l'échéance, une seule fois par canal, qu'elle ne part pas si la pharmacie a confirmé, et que l'échec d'un canal n'empêche pas l'autre ;
  - règlement qui échoue dans la transaction de la dernière réception (solde, stock, document manquant) : la réception n'est pas écrite, l'appel est rejouable, et un test le prouve ; la confirmation forcée par l'admin passe par le même chemin ;
  - double appel ; appel hors ordre.

  Pour un lot déjà enlevé (§2.3-18), une procédure d'incident admin est écrite, avec son outil ou son runbook. Elle ne laisse jamais de stock réservé sans propriétaire.
- `REQ-4-SETTLE-04` — La recette staging règle l'échange par le chemin de production, **et non plus** par `sandboxDeliveryAdvance`. Un test prouve que le règlement est refusé quand un seul des quatre événements manque, pour chaque producteur de livraisons d'échange.
- `REQ-4-SETTLE-05` — Écrans de l'app coursier en prod (`SANDBOX_UX` faux) : les quatre événements sont accessibles, couverts par des tests de widgets. Un essai manuel est fait sur un build staging construit avec `SANDBOX_UX=false` : il traite le doute A8 de l'étape 3 sans attendre l'argent réel.

### 4.4 Configuration
- `REQ-4-CONF-01` — `upsertCity` et `upsertCurrency` ne réécrivent que les champs qu'ils possèdent. `exchangeFee`, `minWithdrawalMinor` et tout champ inconnu sont conservés. Un test reproduit chaque effacement avant correction.
- `REQ-4-CONF-02` — Précision des frais : la grille SCS est en cédis entiers (§2.7-35, D28) ; les frais sont des entiers, validés à l'écriture. Les frais de la ville du pilote sont **strictement positifs** : avec un frais nul, un échange s'accepte sans solde (`acceptExchangeProposal.ts:383-385`).
- `REQ-4-CONF-03` — Le contenu de `system_config/main` prod est **figé par écrit avant l'écriture**, puis relu après :
  - pays : Ghana seul activé ;
  - devise : GHS ;
  - ville du pilote selon D25, avec `deliveryFee` et `exchangeFee` selon D34, calculés depuis la grille SCS (§2.7-35). `exchangeFee` est toujours explicite : s'il manquait, l'échange retomberait sur `deliveryFee × 1.2`, soit 60 % du coût de deux trajets sous D34 ;
  - champs licence du Ghana selon D26 ;
  - aucun opérateur mobile money avec `enabled` et `supportsPayouts` à la fois (TD-MSISDN-AUDIT satisfait par construction) ;
  - plans d'abonnement selon D29.
  - délai de confirmation d'une réception avant information de l'admin : 1 heure (D41), valeur explicite, sans valeur de repli dans le code ;
  - zones de la ville du pilote selon REQ-4-ZONE-01, avec `madina` seule ouverte ;
  - durée de l'essai selon REQ-4-FREE-01, **valeur explicite** : sans elle, l'essai retombe à 30 jours et une pharmacie du pilote perd l'accès à l'inventaire avant l'étape 6, contre D29.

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
- `REQ-4-RESET-03` — **Suppression nominative et récursive** : exactement les chemins de l'inventaire, figés par André, supprimés avec leurs sous-collections. Un chemin apparu après l'inventaire arrête l'opération. Le « zéro » est mesuré par des requêtes de groupe de collections, pas par le premier niveau. Tous les utilisateurs Auth sont supprimés, dont les comptes admin restants (2 comptes désactivés au 21/12 ; 3 documents `admins`, §2.6-31). L'inventaire figé fait foi, pas ce décompte. Les objets Storage sont supprimés. Les index ne sont pas touchés (TD-IDX-ORPHANS).
- `REQ-4-RESET-04` — **Exécution** : par André, depuis Cloud Shell, sous son identité, avec les scripts de L5 extraits au SHA relu. Jamais depuis le poste (étape 2). Le compte de déploiement ne reçoit aucun droit sur les données. Chaque script :
  - exige `--project=mediexchange` explicite et une confirmation qui répète le nom du projet ;
  - tourne à blanc par défaut ;
  - refuse si l'inventaire courant diffère de l'inventaire figé (empreinte) ;
  - n'écrit rien hors de son périmètre.
- `REQ-4-DATA-01` — **Contrôle d'André avant chaque phase de données prod** (prolonge REQ-3-DATA-01), consigné :
  1. avant l'instantané : H0 prod vérifié ; inventaire courant = inventaire figé ; aucune connexion Auth récente ;
  2. avant la suppression : exports terminés et comptés ;
  3. après la suppression : décompte récursif à zéro ; zéro compte Auth ;
  4. avant l'écriture de `system_config` : REQ-4-SEC-05 point 1 (aucun compte ni document apparu depuis la suppression) ; document absent ; frais = prix SCS reçus par écrit, strictement positifs ;
  5. après la création des admins : REQ-4-SEC-05 point 2 ;
  6. après le nettoyage des comptes de test : REQ-4-SEC-05 point 3.

### 4.6 Infrastructure (L4p)
- `REQ-4-INFRA-01` — Les mutations IAM du §3.3 de l'étape 3 (WIF, compte de déploiement, liaison à l'environnement `production`, rôles), puis P4, P6 côté prod, P7, P0b et P0c.
- `REQ-4-INFRA-02` — Liste fermée des autres mutations, chacune consignée :
  - prod : versionnement du bucket des sources ; APIs ; politique de nettoyage Artifact Registry ; applications web enregistrées et variables de dépôt `PHARMAPP_PROD_*` (D12) ; Identity Platform et Email/Password ; domaines autorisés d'Auth pour les deux sites (nécessité à vérifier) ; cibles Hosting ; six secrets inertes (REQ-4-SEC-03) ; bucket d'export (REQ-4-RESET-02) ; stockage de la preuve (D22) ; Storage Rules « tout refuser » posées par André ;
  - prod et staging : compte d'exécution dédié (D24, REQ-4-SEC-04). Le code étant identique pour les deux projets (PROMO-01), le même nom de compte existe dans les deux, ce qui change l'identité d'exécution de Functions déjà prouvées sur staging.
- `REQ-4-INFRA-03` — **Permissions de création.** Le premier `expand` prod **crée** des fonctions, alors que staging n'a fait que des mises à jour. Les permissions de création (dont `run.services.setIamPolicy` et `cloudfunctions.functions.setIamPolicy`, constat 7 du runbook L4) sont listées dans le runbook L4p et vérifiées avant le premier `expand`. Aucun ajout par tâtonnement en prod (REQ-3-IAM-02).
- `REQ-4-INFRA-04` — Accès public des Functions : seules les fonctions d'une liste écrite sont invocables par `allUsers` (callables, webhooks, `health`, inscription). La faisabilité d'un contrôle automatique en `verify` est à établir. À défaut, contrôle manuel consigné. Sur staging, `createAdminUser` est supprimée depuis le 21/12 (404). En prod, le 403 de H0 est recontrôlé avant l'instantané et jusqu'à la suppression de la fonction.

### 4.7 Paramètres du pilote
- `REQ-4-PILOT-01` — Le commerce est confiné à la zone Madina par REQ-4-ZONE-03 (D25 B). Le refus `cross_city` existant reste en place (`functions/src/lib/tradeCurrencyGuard.ts:142`) : toutes les pharmacies du pilote sont dans la ville « accra ». À la vérification de la licence, l'admin contrôle que l'adresse est dans la zone Madina, d'après la liste des quartiers SCS de la zone.
- `REQ-4-PILOT-02` — Coursier : selon D35 et D45. L'inscription coursier crée un compte **inactif** (aujourd'hui actif : `functions/src/createCourierRegistration.ts:246`) ; seul un admin du pays l'active (`setCourierActive`). Un compte inactif ne peut ni s'affecter une livraison (`functions/src/assignCourierToDelivery.ts`) ni écrire un événement de livraison ; la garde est côté serveur, vérifiée dans la transaction. Tests rouges avant, verts après : inscription puis affectation refusée ; activation puis affectation acceptée ; désactivation en cours de course (chemin de récupération : la course est réassignable par un admin). Les comptes coursier de staging sont activés par le même chemin, et la recette staging passe par l'activation. En prod, seul le compte SCS est activé pendant le pilote.
- `REQ-4-PILOT-03` — **Aucun mouvement d'argent en prod avant l'étape 6.** Aucune recharge ne crédite (REQ-4-SEC-03), et les frais sont strictement positifs (REQ-4-CONF-02) : achats et échanges ne peuvent pas aboutir faute de solde. **Réserve (revue v0.4, non revérifiée par l'auteur au-delà d'un contrôle rapide)** : le pont des demandes en mode échange accepte et réserve le stock sans lire de solde (`functions/src/lib/requestProposalBridge.ts:677-760`) ; le manque de solde n'apparaît qu'au règlement. Du stock peut donc rester réservé. Traité par REQ-4-MREQ-03 (D23). L'étape 4 ouvre au mieux l'inscription, la licence et l'inventaire (D32).
- `REQ-4-PILOT-04` — Succursales : chaque succursale a son compte et sa licence (REQ-4-CONF-06). Le nom affiché permet de les distinguer : l'admin vérifie, à la validation de la licence, que le nom porte la localité quand l'enseigne compte plusieurs succursales (ex. « Ernest Chemists – Madina Zongo »).
- `REQ-4-PILOT-05` — Gratuité pendant le pilote : selon D29 et REQ-4-FREE-01 (D33 devient sans objet).

### 4.8 Vérification et sortie
- `REQ-4-VERIFY-01` — `verify` prod selon REQ-3-RECETTE-03, en entier. Aujourd'hui `verify` relit la preuve, l'inventaire et la santé des Functions, leurs révisions, l'`index.html` et la version Hosting, et le contenu des Rules actives (`scripts/deploy.mjs:719-768`). Il ne lit **ni** le `build-info.json` servi **ni** le `projectId` exposé à l'exécution, que RECETTE-03 exige. Le lot L1 ajoute ces deux lectures, pour les deux profils afin que staging les répète, avec un test qui échoue sur un `build-info.json` d'un autre projet ou d'un autre SHA. Attendu en prod : `build-info.json` public des deux sites = `{mediexchange, SHA promu, prod}`. La lecture du `projectId` à l'exécution demande un moyen à choisir (page servie, job navigateur) : non conçu.
- `REQ-4-SMOKE-01` — Contrôle manuel prod sans argent :
  - connexion `super_admin` et lecture de la configuration ;
  - deux comptes pharmacie de test et un compte coursier de test, en zone Madina ; (D47 : deux lignes d'annuaire factices nommées, chargées par l'outil de L5 avec leurs codes d'invitation, puis supprimées avec les comptes ; le coursier de test est activé puis supprimé de même ; aucune exemption dans le code)
  - vérification d'une licence de test ;
  - publication d'un article, et visibilité de cet article depuis l'autre compte ;
  - aucune recharge ne crée de document `payments`.

  Les comptes de test sont ensuite supprimés par l'outil de L5, avec leurs documents (`wallets`, notifications, inventaire) et la libération de leur ligne d'annuaire. La suppression est consignée et recomptée (REQ-4-SEC-05 point 3).

### 4.9 Zones, annuaire et gratuité (lots Z, A, G)
- `REQ-4-ZONE-01` — `system_config` déclare pour la ville « accra » (Ghana) une liste de zones : code, nom, quartiers, interrupteur `open`. Toutes les zones de la carte SCS peuvent y figurer ; seule `madina` est ouverte pendant le pilote. La liste des quartiers de Madina reprend le document SCS (13 quartiers, §2.7-35) ; l'ambiguïté Old Ashongman / Ashongman Estate est levée avec SCS avant l'écriture.
- `REQ-4-ZONE-02` — Chaque pharmacie porte un `zoneCode`, posé **côté serveur** : à l'inscription depuis sa ligne d'annuaire (REQ-4-DIR-02), ou par l'admin à la vérification de la licence. Le client ne peut ni le poser ni le modifier, comme `cityCode` (`firestore.rules:213-222`) ; test sur émulateur. Le compte coursier SCS est rattaché à la ville, sans zone.
- `REQ-4-ZONE-03` — Garde serveur, en échec fermé : création et acceptation de proposition, pont des demandes, affectation du coursier et règlement sont refusés si l'une des deux pharmacies n'a pas de `zoneCode`, ou si sa zone n'est pas ouverte. Même liste de points d'entrée que le refus `cross_city`. Tests : matrice zone ouverte / fermée / absente, des deux côtés. **D44, décidée le 21/12 (B, à confirmer)** : la garde ne vaut que pour une ville qui déclare des zones ; une ville sans zone garde le comportement actuel, et une ville qui a déclaré des zones ne peut plus revenir à zéro zone (refus à l'écriture de la configuration). Pour que staging exerce la garde comme la prod (principe de D22), le `system_config` et les fixtures de staging reçoivent « accra » avec ses zones dans le même lot, et la recette staging joue un échange dans une zone ouverte et un refus dans une zone fermée. **Reste à écrire par le lot** : sort d'une livraison en cours quand sa zone se ferme.
- `REQ-4-ZONE-04` — Les frais restent au niveau de la ville pendant le pilote (une seule zone ouverte, D34) : `resolveCourierFee` n'est pas modifié. Frais par zone ou par localité : étape 7.
- `REQ-4-DIR-01` — La liste du Pharmacy Council (2026 si obtenue, sinon 2024 avec cette mention) est chargée par un script relu, lancé par André depuis Cloud Shell, à partir d'un fichier **hors dépôt**. Seules les pharmacies de la zone Madina sont chargées, après revue des adresses ambiguës (§2.7-36). Collection réservée aux admins : aucune lecture ni écriture client (test sur émulateur). Contenu : licence, nom, adresse, type, quartier, zone. Ni téléphone ni e-mail : la liste n'en porte pas.
- `REQ-4-DIR-02` — Rattachement d'une inscription à sa ligne d'annuaire par **code d'invitation** (D40, option A, décidée le 21/12). Le code est émis par un admin du pays pour une ligne précise, par un callable ; il est à usage unique, stocké sous forme d'empreinte, et porte une date d'expiration. Au Ghana, pendant le pilote, une inscription pharmacie sans code valide est refusée côté serveur ; code inconnu, expiré, déjà utilisé ou lié à une ligne déjà prise : même refus, sans indiquer lequel. Le client ne lit jamais l'annuaire. Durée de validité du code : valeur de configuration à figer (REQ-4-CONF-03). Le rattachement pose côté serveur la licence, le nom et la zone, et marque la ligne comme prise dans la même transaction ; une ligne déjà prise est refusée.
- `REQ-4-DIR-03` — La correspondance avec l'annuaire est un indice, pas une preuve d'identité : la vérification de la licence par l'admin pays reste obligatoire (REQ-4-PILOT-04 compris).
- `REQ-4-FREE-01` — L'essai démarré à la vérification de la licence prend sa durée, ou sa date de fin, dans la configuration du pays (`system_config`), au lieu des 30 jours codés en dur (`functions/src/lib/startTrialForPharmacy.ts:40`, aucun appelant ne passe de durée ; second code en dur : `functions/src/createPharmacyRegistration.ts:51`, pour les pays sans licence obligatoire). **D43, décidée le 21/12 : date de fin par pays**, la même pour toutes les pharmacies du pays ; l'essai d'une pharmacie vérifiée après cette date ne démarre pas. Valeur absente ou invalide pour un pays ouvert : **refus**, sans repli à 30 jours (à confirmer par André). Restent à écrire par le lot : nom du champ, et conduite à l'approche de la date (la changer est une écriture relue de `system_config`). Les invariants du Sprint 3 restent : un seul essai par pharmacie, jamais rallongé par une seconde vérification. Tests rouges avant, verts après.

### 4.10 Demandes de médicament (lot L4, D23)
- `REQ-4-MREQ-01` — Pont achat : le frais de course est résolu par `resolveCourierFee`, comme pour une proposition directe, **et non plus** fixé à 12 % du prix (`functions/src/lib/requestProposalBridge.ts:352`). Test rouge avant, vert après : pour une ville dont le `deliveryFee` est configuré, la livraison créée par le pont porte ce frais.
- `REQ-4-MREQ-02` — Pont échange : la livraison créée porte `stockTransit` v1, écrit par le même code que `acceptExchangeProposal`. Son règlement exige donc les quatre événements de REQ-4-SETTLE-01, avec les mêmes auteurs (D41). Le refus en échec fermé de REQ-4-SETTLE-02 reste en place comme filet.
- `REQ-4-MREQ-03` — Pont échange : à l'acceptation, la part de frais de chaque pharmacie est contrôlée et retenue comme dans `acceptExchangeProposal` ; solde insuffisant = refus, sans stock réservé. **Constat à revérifier par le lot** (B16) : le pont lit les deux wallets (`requestProposalBridge.ts:537-538`), l'auteur n'a pas établi s'il compare un solde.
- `REQ-4-MREQ-04` — Les deux ponts passent par les mêmes gardes que les propositions directes : licence des deux côtés, devise, ville, zone (REQ-4-ZONE-03). Un test par garde et par pont.
- `REQ-4-MREQ-05` — La recette staging joue une demande en mode achat et une demande en mode échange jusqu'au règlement, par le chemin de production (REQ-4-SETTLE-04). Tests des chemins de récupération en premier : annulation de la demande après acceptation d'une offre, offre retirée pendant l'acceptation, double acceptation.

## 5. Preuves d'acceptation

| # | Preuve | Ce qu'elle doit observer |
|---|---|---|
| P4-1 | Lots H et S | Tests : `createAdminUser` et les sept endpoints absents des exports ; classement de tous les `onRequest` ; refus d'un branchement sur l'identifiant du projet. Après déploiement, dans chaque projet : requête anonyme sur chaque adresse des fonctions supprimées = 404, témoin `health` = 200 (les suppressions consignées dans les runs ne suffisent pas : elles sont produites par le code contrôlé). Bouton « Create Test Admin » absent du build servi (REQ-4-SEC-02). En prod, avant la suppression : 403 de H0. |
| P4-2 | Promotion | Tests de refus PROMO-02/04 et PROD-03 (cas du P1 de l'étape 3, plus « staging a bougé entre `expand` et `contract` prod » et « run resté en file puis réveillé », B14) sur fixtures capturées ; séquence d'appels qui précède le refus ; aucun appel mutant. Step PROD-03 exercé sur staging. |
| P4-3 | Règlement | Tests par transition et par chemin de récupération, rouges avant et verts après ; refus de règlement si un événement manque, pour chaque producteur de livraisons d'échange ; refus d'une livraison d'échange sans `stockTransit` ; recette staging réglée par le chemin de production ; essai manuel du build `SANDBOX_UX=false`. |
| P4-4 | Configuration | Tests qui reproduisent l'effacement de `exchangeFee` et de `minWithdrawalMinor` avant correction ; refus d'une licence déjà portée ; migration refusée sur un document existant. |
| P4-5 | Outils de données | Tests sur émulateur : marche à blanc ; refus sans projet, sur mauvais projet, sur inventaire changé, sur chemin inconnu ; sous-collection sous un parent inexistant comptée et supprimée. Sorties consignées. |
| P4-6 | Infrastructure | P4, P6 côté prod, P7, P0b, P0c de l'étape 3 ; sortie de l'API environnement `production` ; permissions de création vérifiées par une méthode écrite dans le runbook L4p (le `preflight` ne les vérifie pas, `scripts/deploy.mjs:616-617`). |
| P4-7 | Cycle staging | Cinq runs verts sur le SHA candidat, lancés et approuvés par André, première tentative, même empreinte Functions. **Limite écrite** : ce cycle n'exerce ni le code PROMO-02/04 (staging n'est jamais promu), ni la création de fonctions en prod. |
| P4-8 | Remise à zéro | Inventaire récursif figé, H0 prod vérifié, exports comptés, décompte récursif à zéro, contrôles DATA-01 consignés. |
| P4-9 | Prod | Runs `preflight`, `expand`, `contract`, `verify` prod verts, lancés par André, un dispatch par phase et jamais de relance (un échec impose un nouveau dispatch, consigné) ; `build-info.json` prod lu par `verify` (REQ-4-VERIFY-01) ; `system_config` relu = contenu figé, zones et durée d'essai comprises ; les trois décomptes de REQ-4-SEC-05, avec la liste des comptes comparée à la liste attendue ; REQ-4-SMOKE-01. |
| P4-10 | Revue | Revue d'architecte de chaque lot de code et des valeurs de REQ-4-CONF-05 ; constats traités par écrit. |
| P4-12 | Demandes de médicament | Tests rouges avant, verts après, pour MREQ-01, MREQ-02 et MREQ-03 ; matrice des gardes par pont ; chemins de récupération ; recette staging des deux modes réglée par le chemin de production, lue dans Firestore. |
| P4-11 | Lots Z, A, G | Matrice de la garde de zone ; Rules sur émulateur pour `zoneCode` et pour l'annuaire ; rattachement concurrent de la même ligne (un seul gagnant) ; essai à durée configurée et invariants d'idempotence ; chargement de l'annuaire à blanc puis réel, décompte consigné. |

## 6. Décisions attendues d'André

| ID | Question | Recommandation |
|---|---|---|
| D21 | Lot H : appliquer H0 tout de suite sur staging **et** sur prod, et lancer H1 avant le gel ? | **Décidée le 20/12 → §1.** Historique : reporté par André le 20/12 (« finissons d'abord la config de staging et production, on revient ensuite sur ce point »), puis lancé le même jour. H0 prod reste obligatoire avant l'instantané ; aucun cycle staging avant la fusion de H1 (un déploiement pourrait rendre la fonction publique à nouveau, non vérifié). |
| D22 | Emplacement de la preuve prod : (A) bucket pour les deux profils, (B) bucket pour la prod seule avec répétition en parallèle sur staging, (C) base Firestore nommée sous condition IAM ? | **Décidée le 21/12 → §1.** Option (A) : un bucket par projet, staging identique à la prod. Coût accepté : amendement de RECETTE-01/04 et recette staging reprouvée. |
| D23 | Demandes de médicament pendant le pilote : désactiver en prod, ou corriger les deux ponts ? | **Décidée le 21/12 → §1.** Corriger les deux ponts (lot L4, §4.10). La recommandation de l'agent (désactiver) n'est pas retenue. |
| D24 | Compte d'exécution dédié des Functions dès l'étape 4, ou défaut Google (Editor probable) accepté jusqu'à l'étape 6 ? | **Décidée le 21/12 → §1** : dédié. Dédié dès l'étape 4, staging compris (REQ-4-INFRA-02). Le rôle du compte prod est à constater d'abord (L4p). La forme exacte dans le code (nom commun aux deux projets) est à vérifier dans la documentation. |
| D25 | Ville du pilote : (A) une ville « madina » dans `system_config` ; (B) une ville « accra » avec un attribut de zone dès maintenant ? | **Décidée le 20/12 → §1.** Option (B), lot Z. |
| D26 | Licence Ghana : licence obligatoire ? règle de format ? délai de grâce ? | **Décidée le 20/12 → §1.** Règle de format tolérante du §2.7-33. Délai de grâce sans objet : d'après le code, il ne sert qu'aux pharmacies inscrites avant l'obligation (`backfillLicenseGracePeriod`), et la prod repart vide ; `setCountryLicenseConfig` exige pourtant une valeur entre 1 et 365, à poser au minimum. |
| D27 | Comptes admin prod : André seul en `super_admin`, plus un admin Ghana nommé ? | **Décidée le 20/12 → §1.** Comptes créés par l'outil L5 (aucun autre créateur après H1) ; adresse de l'admin pays demandée à ce moment, jamais écrite dans le dépôt. |
| D28 | Frais non entiers | **Tranchée par les faits (v0.2)** : la grille SCS est en cédis entiers. Frais entiers. |
| D29 | Abonnement pendant le pilote : prix GHS, ou gratuit ? | **Décidée le 20/12 → §1.** Gratuit ; mécanisme : lot G. |
| D30 | Remise à zéro : Auth entièrement vidé ; instantané sans preuve de restauration ? | Oui pour les deux, vu D17. |
| D31 | Coursier du pilote | **Remplacée par D35 (v0.2)** : la proposition SCS ne prévoit pas que SCS utilise l'app (§2.7-37). |
| D32 | Ouverture en étape 4 : inscription, licence et inventaire sans transactions, ou rien avant l'étape 6 ? | **Décidée le 20/12 → §1.** Option (B), avec préchargement (lot A). |
| D33 | Essai gratuit : vérifier les licences juste avant l'étape 6, ou allonger l'essai pour le pilote ? | Sans objet après D29 (gratuité) et REQ-4-FREE-01. |
| D34 | Frais du pilote : (A) un frais par ville, calé sur le montant le plus haut de la grille : achat = une collecte + le dépôt le plus haut ; échange = deux fois ce montant. Aucun code. (B) frais selon la localité de destination : attribut de localité sur la pharmacie, table des dépôts dans `system_config`, calcul à l'acceptation. Code de règlement, revue obligatoire. | **Décidée le 20/12 → §1.** Un frais unique au tarif Madina (variante de l'option A), sous réserve des questions 0 et 1 à SCS. Partage 50/50 inchangé. |
| D35 | Qui fait avancer la course dans l'app ? (A) un compte coursier « SCS » opéré par un opérateur MedOak, qui reporte les étapes d'après le suivi de SCS ; (B) SCS opère ce compte lui-même, ce que la proposition ne prévoit pas ; (C) attendre l'API (étape 7). | **Décidée le 20/12 → §1.** Option (B), repli (A) si SCS refuse. Donnée d'entrée de L2 : la **réception est confirmée par la pharmacie destinataire** dans l'app, pas par le coursier. Les gains du compte s'accumulent dans son wallet ; le paiement réel de SCS est hebdomadaire et hors app (étapes 5 et 6). |
| D36 | Pharmacies admises : seulement les localités tarifées (152 sur 205, §2.7-36), ou toute la zone avec chiffrage SCS au cas par cas ? | **Décidée le 20/12 → §1.** Toute la zone Madina au tarif Madina, à faire accepter par SCS (question 1). S'il refuse : la course vers Adenta Frafraha ou Oyibi coûte 10 GH₵ de plus à MedOak, et les sept quartiers non tarifés restent à chiffrer. |
| D37 | Produits exclus par SCS (chaîne du froid, contrôlés, injectables) : (A) règle opérationnelle : charte signée par les pharmacies du pilote, SCS refuse à la collecte ; (B) filtre serveur (forme galénique, drapeau produit). | (A) pour l'étape 4, (B) après le pilote. Sous (A), un refus à la collecte doit pouvoir s'annuler en rendant fonds et stock : à vérifier dans L2 (REQ-4-SETTLE-05). |
| D38 | Calendrier : SCS vise un lancement en janvier 2027. Or aucune transaction n'est possible en prod avant l'étape 6 (REQ-4-PILOT-03), donc aucune course SCS. (A) confirmer à SCS une date postérieure à l'étape 6 ; (B) permettre des courses avant l'argent réel, avec des soldes de pilote financés par MedOak (modifie PILOT-03 et SEC-03, à revoir) ; (C) premières courses hors app. | (A) : ne pas s'engager sur une date de janvier tant que les étapes 4 à 6 ne sont pas livrées. La proposition laisse la date exacte ouverte. |
| D39 | Montants SCS dans le dépôt public : les reproduire dans ce contrat, ou les garder hors dépôt ? | Hors dépôt jusqu'à accord de SCS. La grille est un document commercial adressé à MedOak ; les frais résultants seront visibles des pharmacies dans l'app. Le contenu figé de `system_config` (REQ-4-CONF-03) est alors consigné hors dépôt. |
| D40 | Rattachement d'une inscription à l'annuaire : (A) **code d'invitation** à usage unique, remis par l'admin pays à la pharmacie recrutée et lié à sa ligne ; inscription sans code refusée au Ghana pendant le pilote ; (B) correspondance sur le numéro de licence saisi. | **Décidée le 21/12 → §1** : (A). Avec (B), n'importe qui peut saisir la licence d'une autre pharmacie et prendre sa ligne avant elle ; (A) colle au recrutement discret de D32. |
| D19 | Confirmer l'amendement de la v0.2 : une course coûte une collecte fixe plus un dépôt selon la destination, sans notion d'intrazone ? | À confirmer après la réponse de SCS à la question 0. Aucun frais n'est figé avant. |
| D41 | Règlement d'un échange (B-1 de la revue v0.4) : qui écrit chacun des quatre événements (enlèvement de l'aller, réception de l'aller, enlèvement du retour, livraison du retour), et qui déclenche le règlement ? D35 dit « réception confirmée par la pharmacie destinataire » ; SETTLE-01/02/03 disent « coursier assigné seul ». | **Décidée le 21/12 → §1** : option B, confirmation forcée par un admin, admin informé du retard. Précisions du 21/12 : délai d'**une heure** (valeur de configuration, REQ-4-CONF-03), **deux canaux** (back-office et e-mail), règlement **dans la transaction de la dernière réception**. L'heure court depuis l'enlèvement correspondant (confirmé par André le 21/12, à adapter au besoin). Plus aucune précision ouverte. |
| D42 | Refuser les relances d'un run dans le job `gate` (`GITHUB_RUN_ATTEMPT` ≠ 1), en plus de la condition WIF (B13) ? | Oui : deux barrières indépendantes. Demande un amendement de `deploy.yml`, poussé par André. |
| D43 | Gratuité (M-4) : durée en jours ou date de fin ; nom du champ ; valeur de la prod ; refus ou repli silencieux si la valeur manque. | Date de fin par pays, valeur obligatoire pour un pays ouvert, refus si elle manque. Le repli à 30 jours contredit D29. |
| D44 | Garde de zone (M-3) : toute ville, ou seulement celles qui déclarent des zones ? | Seulement les villes qui déclarent des zones, et une ville qui en a déclaré ne peut plus revenir à zéro zone. Mettre à jour les fixtures de staging dans le même lot. |
| D45 | Coursiers pendant le pilote (M-7) : inscription fermée, compte inactif jusqu'à validation par un admin, ou affectation réservée à une liste ? | Compte coursier inactif par défaut, activé par un admin. Change le comportement actuel : revue obligatoire. |
| D46 | Fenêtre entre la remise à zéro et le premier déploiement prod (M-1) : l'ancienne app, les Functions de mai et les Rules d'avril restent en ligne sur une base vide pendant tout le développement des lots. (A) remettre à zéro juste avant l'ouverture, après les autres lots ; (B) neutraliser l'ancienne surface dès la remise à zéro (Hosting, accès public des endpoints d'inscription), ce qui ajoute des mutations prod. Et dans tous les cas : que faire d'un compte ou d'un document apparu ? | (A), avec une procédure écrite pour l'écart : nouvel inventaire, nouveau gel, suppression nominative. |
| D47 | Comptes de test de REQ-4-SMOKE-01 (M-8) : lignes d'annuaire factices réservées au test, ou exemption du code d'invitation pour un compte marqué test ? | Deux lignes factices nommées, chargées puis supprimées par l'outil de L5 ; pas d'exemption dans le code. |

**Entrées attendues** : grille SCS **reçue le 20/12** (proposition du 02/12/2026, non contraignante) ; réponses de SCS aux questions ci-dessous ; carte numérique des zones si SCS l'a ; liste 2026 du Pharmacy Council ; identité de l'admin Ghana éventuel.

**Questions à poser à SCS** :
0. Prix d'une course dont le vendeur et l'acheteur sont tous deux dans la zone Madina : 40 GH₵, ou collecte 40 + dépôt 50 = 90 GH₵ comme l'écrit la proposition ?
1. Acceptez-vous d'appliquer le tarif Madina à toute la zone, y compris Adenta Frafraha, Oyibi et les sept quartiers non listés (Kisseman, Westland, Old Ashongman, Pantang, Abokobi, Ashiyie, Amrahia) ?
2. Échange physique : deux courses facturées (deux collectes, deux dépôts), ou un aller-retour à prix propre ?
3. Les « returns » facturés à part couvrent-ils le trajet retour d'un échange, ou seulement le retour d'une livraison infructueuse ?
4. Montant d'une livraison infructueuse et de l'attente.
5. Old Ashongman (zone Madina) et Ashongman Estate (zone Lapaz) : confirmer la frontière.
6. Vos livreurs ou votre dispatch peuvent-ils utiliser l'app pour faire avancer les statuts (D35) ?
7. La date de lancement peut-elle suivre la mise en production (étape 6) plutôt qu'une date fixe en janvier ?
8. Montants avec ou sans taxes.

## 7. Doutes de l'auteur

- **B1** — L2 est le lot le plus risqué : il touche au règlement, donc à l'argent et au stock. Faire converger le chemin sandbox et le chemin prod sur un seul cœur peut casser la recette staging existante. Les chemins de récupération sont là où les défauts naîtront (REQ-4-SETTLE-03).
- **B2** — Clos le 21/12 : D22 retient l'option (A). Le code de preuve change donc pour les deux profils, et la recette staging est à reprouver (REQ-4-PROOF-01).
- **B3** — La remise à zéro est une procédure humaine en Cloud Shell. Les gardes des scripts (projet, confirmation, empreinte d'inventaire) réduisent l'erreur, sans l'exclure.
- **B4** — Non vérifié : contenu de la prod ; liste et plateformes des fonctions prod ; Rules et Storage Rules prod ; rôles du compte d'exécution prod ; Identity Platform, applications web et secrets prod ; conditions IAM Firestore par base ; forme d'un compte d'exécution commun aux deux projets ; sort de l'accès public d'un service Cloud Run après un nouveau déploiement ; corps complet du webhook mobile money et de `createCourierUser`.
- **B5** — `createAdminUser` a été public en prod d'au moins mai au 20/12. H2 (§3.1) ne trouve aucune trace de création, mais ne voit que 30 jours de journaux et les documents encore présents. Un abus ancien, effacé depuis, reste possible et invérifiable. Quatre adresses tierces ont interrogé l'endpoint en prod : il était connu hors de l'équipe. La remise à zéro efface comptes et données ; elle ne dit rien d'une éventuelle lecture de données avant elle.
- **B6** — D25 (B) évite une migration à l'étape 7, au prix d'un lot de code de plus (Z) qui ajoute une garde à toutes les transactions. Une pharmacie sans `zoneCode` est refusée partout (échec fermé voulu) : l'inscription et la vérification doivent toujours le poser.
- **B11** — Le préchargement part d'une liste annuelle. Une pharmacie qui n'est plus « in good standing » peut figurer dans la liste 2024 : charger la liste 2026 si possible, et garder la vérification par l'admin pays (REQ-4-DIR-03).
- **B12** — Écart de prix (D19) : 40 ou 90 GH₵ pour une course dans la zone. Facturer 40 GH₵ quand SCS facture 90 coûte 50 GH₵ par course à MedOak. Aucun frais n'est figé avant la réponse écrite de SCS.
- **B7** — Ouvrir l'inscription sans argent (D32) expose les pharmacies à des échecs si elles tentent d'échanger. L'information passe par le recrutement, pas par l'app.
- **B8** — Entre la remise à zéro et le premier `expand`, l'ancien code et l'ancienne app de mai tournent sur une base vide, avec les anciennes Rules (inconnues). Entre `expand` et `contract`, le nouveau code tourne avec ces mêmes Rules. Tout document créé dans ces fenêtres est vu par REQ-4-SEC-05 avant l'écriture de `system_config` ; il n'est pas empêché.
- **B9** — Les résiduels A9, A10 et A11 de l'étape 3 sont à réévaluer avant l'étape 6. Ils pèsent déjà sur l'approbation des déploiements prod de l'étape 4 : je propose de les accepter tels quels pour cette étape, sans argent réel.
- **B10** — La grille SCS vient d'une proposition non contraignante : les montants peuvent changer à la signature. REQ-4-CONF-03 les fige au moment de l'écriture ; une révision de SCS impose une nouvelle écriture relue. Sous D34 (tarif Madina pour toute la zone), le coût facturé par SCS dépasse le frais encaissé pour Adenta Frafraha et Oyibi (D36), pour les localités non tarifées et pour les frais annexes (infructueux, attente) : un rapprochement hebdomadaire avec le relevé SCS relève de l'étape 5.

- **B13** — Relance d'un run. Une relance relit le plancher de son premier lancement. La seule barrière est la condition WIF `assertion.run_attempt == '1'` (REQ-3-IAM-04). Lue côté Google le 21/12 sur staging : présente, fournisseur actif, un seul fournisseur dans le pool, compte `deployer-ci` sans clé et lié au seul environnement `staging`. Elle n'a pas été éprouvée par une relance réelle, que le mode opératoire interdit. En prod elle n'existe pas encore (L4p). Un refus des relances dans `gate` doublerait cette barrière, au prix d'un amendement de `deploy.yml`.
- **B14** — Un run resté en file d'attente peut se réveiller longtemps après (run #19, §2.1-7). Le groupe de concurrence de `deploy.yml` (niveau job) le fait alors passer devant les lancements suivants. PROMO-02 retient le dernier run par `run_started_at` : le #19 a démarré avant le #20, il ne devrait pas fausser la sélection. C'est à prouver sur les fixtures réelles de REQ-4-PROMO-01, qui doivent inclure ce cas. Mode opératoire : devant un run bloqué, lire son état par l'API avant tout nouveau lancement, et l'annuler plutôt que l'approuver s'il se réveille.
- **B15** — **Retiré en v0.5 : ce doute était faux.** L'auteur avait conclu du journal du run #23, muet après les contrôles communs. Le code fait en `verify` des lectures distantes qui n'affichent rien quand elles réussissent (`scripts/deploy.mjs:719-768`). Ce qui manque à `verify` est l'identité du build (REQ-4-VERIFY-01).
- **B16** — Les constats M-3, M-5 et M-7 de la revue v0.4 reposent sur des lectures de code que l'auteur n'a contrôlées que par sondage (présence de `isActive: true` à l'inscription coursier, absence de lecture de wallet dans le pont). Chacun est à revérifier par le lot qui le traite.

## 8. Ordre d'exécution (après gel)

1. Lot H — **fait** : H0 (20/12, deux projets), H1 fusionné, plancher relevé, cycle staging du 21/12, H2 en partie (21/12 ; reste la recherche dans `system_config`). Reste la suppression de `createAdminUser` en prod, au point 7.
2. Runbook L4p écrit (doc) ; André exécute L4p. L'inventaire des Functions de la prod (nom, région, plateforme, runtime, déclencheur) vient d'une commande de lecture du runbook L4p ou de l'outil d'inventaire de L5, **pas du `preflight`** : tant que `allowedDeletions` prod est vide, le `preflight` prod refuse `UNEXPECTED_REMOTE_FUNCTION` et ne cite que les noms en trop (`scripts/deployChecks.mjs:438-444`). André fige `allowedDeletions` prod d'après cet inventaire. P6 prod, P7, P0b, P0c ici. **P4 (`preflight` prod vert) n'est exigible qu'au point 7**, sur un SHA qui porte la liste.
3. Lot L5 (outils de données) : revue, PR, fusion par André.
4. Lots S, L1 **sans l'ouverture**, L2, L3, L4, Z, A, G : revue par lot, PR, fusion par André ; `deploy.yml` poussé par André (D42 compris).
5. Remise à zéro (André, Cloud Shell), **juste avant l'ouverture** (D46) : inventaire récursif, liste des chemins figée, DATA-01 points 1-2, instantané, suppression, DATA-01 point 3.
6. Fusion de l'ouverture (REQ-4-OPEN-01), puis cycle staging de 5 phases sur le SHA candidat (P4-7). L'ancienne app ne reste sur une base vide que le temps de ce cycle et du point 7.
7. Décompte de la prod (REQ-4-SEC-05) ; `preflight`, `expand`, `contract`, `verify` prod (André lance et approuve depuis GitHub Mobile).
8. DATA-01 point 4, écriture de `system_config`, création des admins (L5), chargement de l'annuaire (REQ-4-DIR-01), DATA-01 point 5, audits REQ-4-CONF-04.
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

### Revue v0.4 (21/12/2026, agent Claude, lecture seule) — « gelable après corrections ; la structure tient »

Les quatre bloquants ont été revérifiés par l'auteur dans le contrat et dans le code. Les majeurs ne l'ont été que par sondage (B16). Aucun constat n'est rejeté.

| Constat | Traitement en v0.5 |
|---|---|
| B-1 : D35 contredite par SETTLE-01/02/03 | Accepté. Contradiction signalée en tête du §4.3 ; **D41 décidée le 21/12**, SETTLE-01/02/03 réécrits ; plus de précision ouverte |
| B-2 : §8 point 2 inexécutable, le `preflight` prod refuse | Accepté (`deployChecks.mjs:438-444`, `deployProfiles.mjs:170`). §8 point 2 réécrit, P4 déplacé au point 7 |
| B-3 : REQ-4-VERIFY-01 sans lot ; B14 absent des exigences | Accepté (`deploy.mjs:719-768`). VERIFY-01 réécrit, ajouté à L1 ; B14 dans REQ-4-PROMO-01 et P4-2 |
| B-4 : exigences « selon Dxx » sur des décisions ouvertes | Accepté. Statut « non gelable en l'état » ; D19, D42 à D47 ajoutées au §6 ; D22, D23, D24 et D40 décidées le 21/12 ; D42 à D47 restent à trancher |
| M-1 : fenêtre B8 étirée sur tout le développement | D46 décidée le 21/12 (A) : remise à zéro déplacée au point 5 du §8 ; conduite sur écart écrite dans REQ-4-SEC-05 |
| M-2 : REQ-4-SEC-05 insatisfaisable, preuve circulaire, pas de recomptage | Accepté. SEC-05 réécrit en trois décomptes ; DATA-01 point 6 ; P4-9 |
| M-3 : lot Z (staging, portée, zones absentes du contenu figé) | Accepté. Zones ajoutées à CONF-03 ; portée : D44 décidée le 21/12 (B) |
| M-4 : REQ-4-FREE-01 trop lâche, repli silencieux | Accepté (`createPharmacyRegistration.ts:51` vérifié). Durée ajoutée à CONF-03 ; conception : **D43** |
| M-5 : L4 sans exigence ; pont échange sans contrôle de solde | Accepté. D23 décidée le 21/12 : exigences REQ-4-MREQ-01 à 05 et preuve P4-12 |
| M-6 : amendements implicites de l'étape 3 | Accepté. Déclarés à la ligne « Prolonge ». Journaux Data Access Firestore : non traité, à décider avec INFRA-02 |
| M-7 : coursier tiers actif d'office | D45 décidée le 21/12 (B) : REQ-4-PILOT-02 réécrite |
| M-8 : SMOKE-01 incompatible avec les lots A et Z | D47 décidée le 21/12 (A) ; nettoyage précisé |
| m-1 : §2.2-8 au présent sur du code disparu | Accepté. Passé, renvoi à l'arbre d'avant H1 |
| m-2 : §2.6-31 se contredit, RESET-03 | Accepté. Les deux corrigés |
| m-3 : §3.2 et feuille de route périmés sur les zones | Accepté |
| m-4 : B10 et CONF-03 citent « D34 (A) » | Accepté |
| m-5 : textes périmés après H1 | Accepté (INFRA-04, P4-1). La ligne D21 du §6 est un historique, laissée |
| m-6 : P0c absent de INFRA-01 | Accepté |
| m-7 : §2.2-9, lecture et non écriture | Accepté (`firestore.rules:45, 58, 64, 140, 372, 404` relues) |
| m-8 : H2 déclaré fait mais incomplet ; identité de lecture | Accepté. H2 non clos ; identité écrite ; à valider par André |
| m-9 : annuaire « réservé aux admins » et « aucune lecture client » | Traité par D40 (A) : le client ne lit jamais l'annuaire, le rattachement passe par un callable (REQ-4-DIR-02) |
| m-10 : REQ-4-CONF-02, « validés à l'écriture » par qui | Non traité : à préciser dans L3 |
| m-11 : « première tentative » inatteignable après un échec | Accepté. P4-9 |
| m-12 : `exchangeCancel` et endpoints d'argent hérités | Non traité : relève du classement du lot S |
| §5-1 : B15 contredit par le code | Accepté. **L'auteur s'était trompé** ; B15 retiré |
| Preuves creuses (P4-1, P4-6, P4-9) | Accepté pour ces trois. P4-11 (annuaire, essai), SEC-03 et SEC-01 : non traités, à reprendre avec D40, D43 et le lot S |
| Exigences sans preuve au §5 (SEC-04, PROOF-01, OPEN-01, CONF-02, CONF-04, INFRA-02, INFRA-04, PILOT-01/02/04, ZONE-01, DIR-03, RESET-02) | Non traité : à compléter avant le gel, après les décisions du §6 |
| Références du §2 | Corrigées : `deployProfiles.mjs` (trois lignes), `index.ts` (six lignes) ; §2.2-8 renvoyé à l'arbre d'avant H1 |
