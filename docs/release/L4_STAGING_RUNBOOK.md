# L4 staging : WIF, compte de déploiement, environnements GitHub

> Contrat : [CONTRACT_STEP3_DEPLOY_GHA.md](CONTRACT_STEP3_DEPLOY_GHA.md) §3.1 L4, §4.1, GHA-06, P7, P8.
> Exécutant : **André**, depuis Cloud Shell (`mediexchange-staging`) et l'interface GitHub. Aucun agent n'exécute ces commandes ; aucun ADC local.
> Rédigé le 04/12/2026. **Exécuté par André le 06/12/2026 sur `mediexchange-staging`** : relevé et écarts en §F. Premier passage du workflow (P2) réussi le 19/12/2026, nouveau cycle le 20/12 (fin du §F).

Rôles déduits du source de firebase-tools 15.24.0 (REQ-3-IAM-02). Les constats qui vont avec sont en fin de document. La répétition staging (P2) confirme ces rôles ; tout refus observé est consigné ici avant d'ajouter quoi que ce soit.

## A. Lectures préalables (aucune mutation)

Coller le résultat de chaque commande dans la PR, sans clé ni jeton.

```bash
P=mediexchange-staging
gcloud config set project $P
N=$(gcloud projects describe $P --format='value(projectNumber)'); echo $N

# A1. Le compte App Engine existe-t-il ? (firebase-tools teste actAs dessus, constat 2)
gcloud iam service-accounts describe $P@appspot.gserviceaccount.com 2>&1 | head -5

# A2. Compte d'exécution des fonctions gen2 (constat 3)
gcloud iam service-accounts describe $N-compute@developer.gserviceaccount.com --format='value(email,disabled)'
gcloud projects get-iam-policy $P --flatten='bindings[].members' \
  --filter="bindings.members:$N-compute@developer.gserviceaccount.com" --format='value(bindings.role)'

# A3. Bucket des sources GCF v2 : nom réel et versionnage (deployRemoteProof.mjs:144)
gcloud storage buckets list --format='value(name)' | grep gcf
gcloud storage buckets describe gs://gcf-v2-sources-$N-europe-west1 --format=json | grep -i versioning

# A4. Politique de nettoyage Artifact Registry (constat 6)
gcloud artifacts repositories describe gcf-artifacts --location=europe-west1 --format=json | grep -i -A3 cleanup

# A5. Secrets existants (constat 4)
gcloud secrets list --format='value(name)'

# A6. Contenu des rôles candidats (lever les « à vérifier »)
for r in cloudfunctions.developer cloudscheduler.admin firebasehosting.admin firebaserules.admin \
         datastore.indexAdmin datastore.user serviceusage.serviceUsageConsumer secretmanager.viewer; do
  echo "== $r"; gcloud iam roles describe roles/$r --format='value(includedPermissions)' | tr ';' '\n' \
    | grep -E 'getMetadata|rulesets.test|run.services|generateServiceIdentity|firebase.clients|setIamPolicy' ; done
```

Point d'arrêt : si A1 montre que le compte `@appspot` existe, voir la décision 2 ci-dessous avant B.

## B. Mutations (liste fermée, §3.3 transposée à staging)

### B1. Pool et fournisseur OIDC

Condition REQ-3-IAM-04. Identifiants relevés par l'API GitHub le 04/12/2026 : dépôt `1043977195`, propriétaire et acteur `crepmaster` = `50635535`.

```bash
gcloud iam workload-identity-pools create github-deploy --location=global \
  --display-name="GitHub deploy"

gcloud iam workload-identity-pools providers create-oidc github --location=global \
  --workload-identity-pool=github-deploy \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.environment=assertion.environment,attribute.actor_id=assertion.actor_id,attribute.run_attempt=assertion.run_attempt" \
  --attribute-condition="assertion.repository_id == '1043977195' && assertion.repository_owner_id == '50635535' && assertion.workflow_ref == 'crepmaster/pharmapp/.github/workflows/deploy.yml@refs/heads/main' && assertion.ref == 'refs/heads/main' && assertion.event_name == 'workflow_dispatch' && assertion.environment == 'staging' && assertion.run_attempt == '1' && assertion.actor_id == '50635535'"
```

### B2. Compte de déploiement et liaison WIF

```bash
gcloud iam service-accounts create deployer-ci --display-name="GitHub Actions deployer"
SA=deployer-ci@$P.iam.gserviceaccount.com

gcloud iam service-accounts add-iam-policy-binding $SA --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$N/locations/global/workloadIdentityPools/github-deploy/attribute.environment/staging"
```

### B3. Rôles au niveau du projet

```bash
for r in cloudfunctions.developer cloudscheduler.admin firebasehosting.admin firebaserules.admin \
         datastore.indexAdmin datastore.user serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$SA --role=roles/$r --condition=None; done

# Rôle personnalisé au lieu de run.admin et firebase.viewer (bien plus larges). Permissions à vérifier en A6.
gcloud iam roles create deployerCiExtra --project=$P --title="Deployer CI extra" --stage=GA \
  --permissions=run.services.getIamPolicy,run.services.setIamPolicy,firebase.projects.get,firebase.clients.get,resourcemanager.projects.get
gcloud projects add-iam-policy-binding $P --member=serviceAccount:$SA \
  --role=projects/$P/roles/deployerCiExtra --condition=None
```

### B4. Rôles portés par une ressource

```bash
# actAs sur le compte d'exécution SEULEMENT (REQ-3-IAM-03) ; jamais au niveau du projet
gcloud iam service-accounts add-iam-policy-binding $N-compute@developer.gserviceaccount.com \
  --member=serviceAccount:$SA --role=roles/iam.serviceAccountUser
# + le compte @appspot seulement selon la décision 2

# Secrets : lecture des métadonnées de version, pas du contenu (validate.js:236-262)
for s in PAYSTACK_SECRET_KEY MTN_MOMO_SUBSCRIPTION_KEY MTN_MOMO_API_USER MTN_MOMO_API_KEY \
         ORANGE_CALLBACK_TOKEN MOMO_CALLBACK_TOKEN; do
  gcloud secrets add-iam-policy-binding $s --member=serviceAccount:$SA --role=roles/secretmanager.viewer; done

# Bucket des sources (nom confirmé en A3) : lecture objets + métadonnées du bucket
gcloud storage buckets add-iam-policy-binding gs://gcf-v2-sources-$N-europe-west1 \
  --member=serviceAccount:$SA --role=roles/storage.objectViewer
gcloud storage buckets add-iam-policy-binding gs://gcf-v2-sources-$N-europe-west1 \
  --member=serviceAccount:$SA --role=roles/storage.legacyBucketReader
```

### B5. Délibérément non accordé

Chacun de ces chemins échoue bruyamment s'il se présente ; il est alors traité par André hors CI, et consigné :
- `resourcemanager.projects.setIamPolicy` : liaisons des agents de service, nouveau type de déclencheur seulement ;
- `secretmanager.secrets.setIamPolicy` : nouveau couple secret / compte ;
- `serviceusage.services.enable` : activation d'API ;
- `artifactregistry.*` : voir constat 6 ;
- `cloudfunctions.functions.setIamPolicy` : nécessaire seulement à la **création** d'une fonction `onRequest` (constat 7).

### B6. Contrôle P7

```bash
gcloud iam service-accounts keys list --iam-account=$SA --managed-by=user   # attendu : vide
```

## C. GitHub (interface web, André seul)

Settings → Environments :
1. `staging` : required reviewer **André** ; deployment branches **`main` seulement** ; `prevent_self_review` laissé décoché.
2. Variables de l'environnement `staging` :
   - `WIF_PROVIDER` = `projects/<N>/locations/global/workloadIdentityPools/github-deploy/providers/github` ;
   - `WIF_SERVICE_ACCOUNT` = `deployer-ci@mediexchange-staging.iam.gserviceaccount.com`.
3. Settings → Variables → Repository : les 12 `PHARMAPP_{STAGING,PROD}_{APP,ADMIN}_{API_KEY,APP_ID,SENDER_ID}` (D12). Les valeurs prod peuvent attendre L4 prod, mais `deploy.yml` les transmet ; vides, un build prod refuserait, pas un build staging (à confirmer au premier run).
4. Secrets de l'environnement `staging` pour la phase `recette` (L5), injectés dans le seul step de recette : `PHARMAPP_RECETTE_SELLER_EMAIL`, `PHARMAPP_RECETTE_SELLER_PASSWORD`, `PHARMAPP_RECETTE_BUYER_EMAIL`, `PHARMAPP_RECETTE_BUYER_PASSWORD`, `PHARMAPP_RECETTE_COURIER_EMAIL`, `PHARMAPP_RECETTE_COURIER_PASSWORD`. Ce sont les identifiants des trois comptes de démo de l'Ordre (UID `demo-ordre-2026-09-28-{seller,buyer,courier}`). Aucun fichier `accounts.json` n'existe plus sur le poste : vérifier dans la console Auth staging que ces trois comptes existent ; si un mot de passe est perdu, le réinitialiser depuis la console. La recette ne lit pas Auth par l'Admin SDK : aucun rôle `firebaseauth.*` n'est nécessaire.
5. P8 : `gh api repos/crepmaster/pharmapp/environments/staging` → sortie consignée, avec `can_admins_bypass` tel quel.

## D. Décisions d'André (04/12/2026)

Tranchées : 1 = rôle personnalisé `deployerCiExtra` ; 2 = oui, `serviceAccountUser` aussi sur `@appspot` s'il existe, écart écrit à IAM-03 ; 3 = aucune lecture Artifact Registry pour le CI, politique de nettoyage posée une fois à la main. Le point 4 est un constat, reporté à §6.4 du contrat.

Pour la décision 2, ajouter en B4 si A1 a trouvé le compte :

```bash
gcloud iam service-accounts add-iam-policy-binding $P@appspot.gserviceaccount.com \
  --member=serviceAccount:$SA --role=roles/iam.serviceAccountUser
```

Pour la décision 3, une fois, avant P2 :

```bash
firebase functions:artifacts:setpolicy --project mediexchange-staging
```

Options présentées :

1. **Rôle personnalisé** `deployerCiExtra` (recommandé) ou `roles/run.admin` + `roles/firebase.viewer` (plus simples, beaucoup plus larges).
2. **Compte `@appspot`** (si A1 le trouve) : firebase-tools refuse le deploy Functions sans `actAs` dessus. Options : (a) accorder aussi `serviceAccountUser` sur ce compte, écart écrit à IAM-03 ; (b) ne pas l'accorder et constater en P2 si le refus se produit. Recommandation : (a) pour staging, en consignant l'écart.
3. **Artifact Registry** : ne pas accorder de lecture (avertissement seulement), et poser une fois la politique de nettoyage à la main (`firebase functions:artifacts:setpolicy --project mediexchange-staging`, commande nommée par le CLI lui-même). Recommandé.
4. **`roles/datastore.user`** : lecture-écriture de **toute** la base, sans moyen de le réduire à `deployment_proofs`. Acceptable en staging ; pour la prod, c'est le prérequis §6.4 du contrat.

## Constats issus du source (firebase-tools 15.24.0)

1. `requirePermissions` avale ses refus (`lib/requirePermissions.js:19-28`) : les listes de permissions du CLI ne contrôlent rien ; seuls les appels réels échouent. Vérifié à la lecture le 04/12.
2. `checkServiceAccountIam` teste `actAs` sur `<projet>@appspot.gserviceaccount.com` (`lib/deploy/functions/checkIam.js:31-47`) : fatal si le compte existe et refuse, ignoré s'il n'existe pas. Vérifié à la lecture.
3. Compte d'exécution gen2 et OIDC du job Scheduler = compte compute par défaut (`lib/deploy/functions/ensure.js:28-29`, `lib/gcp/cloudscheduler.js:135-136`).
4. Six secrets Secret Manager ; `versions/latest` lu à chaque deploy, échec fatal (`lib/deploy/functions/validate.js:236-262`).
5. `generateServiceIdentity` (pubsub, eventarc) appelé à **chaque** deploy gen2, échec fatal (`lib/gcp/serviceusage.js:22-33`, vérifié à la lecture). **Permission requise inconnue** : `serviceUsageConsumer` pourrait ne pas suffire. Premier point à observer en P2.
6. Artifact Registry : lecture refusée → avertissement ; accordée sans politique de nettoyage → **échec** en `--non-interactive` après le déploiement des fonctions (`lib/deploy/functions/prompts.js:182-190`, vérifié à la lecture).
7. Création ≠ mise à jour : une nouvelle fonction exige `run.services.setIamPolicy` (invocateur) et, pour `onRequest`, `cloudfunctions.functions.setIamPolicy`. La répétition staging n'exercera probablement que la mise à jour ; le premier `expand` prod **créera** les 6 callables F-LICENSE (risque A2 du contrat).
8. Phase `contract` : lit `exchange_proposals`, `deliveries`, `ledger` et écrit `deployment_proofs` → `datastore.user`.
9. La phase `recette` (L5) se connecte avec les identifiants des comptes de recette (REST `signInWithPassword`) et ne lit pas Auth par l'Admin SDK : aucun rôle `firebaseauth.*`. Ses écritures Admin (réensemencement, reçu) relèvent de `datastore.user`.

Incertitudes non levées : le nom de la permission de `generateServiceIdentity` ; si l'API GCF v2 exige de l'appelant des permissions `eventarc.*` pour les déclencheurs Firestore ; la présence de `datastore.databases.getMetadata` dans les rôles retenus ; si `secretAccess` est bien sans effet en régime établi.

## E. Phase `recette` : premier passage et refus

**Premier passage (P2 recette).** Il doit exercer au moins une fois la transaction de réensemencement réelle, seule partie de L5 qu'aucun test local ne charge. Pour cela, abaisser à la main le solde `available` du portefeuille acheteur de recette sous 120 000 avant de lancer, puis constater dans la sortie `accounts: 1 fixture writes` et la valeur remise à 120 000.

**Refus qui demandent un geste manuel** (la recette ne modifie rien hors fixtures et ne défait rien) :

| Code | Cause probable | Geste |
|---|---|---|
| `RECETTE_FOREIGN_INFLIGHT` | Proposition ou livraison ouverte avec un compte hors recette (souvent : proposition laissée sur le lot vendeur publié) | La rejeter ou l'annuler à la main dans l'app, avec le compte concerné |
| `RECETTE_FEE_CHANGED` | Frais de ville staging modifiés | Relire le nouveau frais, mettre à jour `courierFees` dans `deployProfiles.mjs` par un changement relu ; une transaction acceptée à l'ancien frais reste en attente jusque-là |
| `RECETTE_FUNDS_HELD` / `RECETTE_STOCK_RESERVED` | Fonds bloqués ou déduits, stock réservé, sans transaction de recette en cours | Retrouver le flux d'origine (ledger, propositions) ; ne pas remettre à zéro à la main sans comprendre |
| `RECETTE_FIXTURE_MISSING` / `RECETTE_FIXTURE_INVALID` | Comptes ou lots de démo absents, créés en mode `existing`, profil coursier sans `role: "courier"`, date d'expiration illisible | Recréer les fixtures avec `prepareDemoStaging.mjs` en mode `create` |
| `RECETTE_FIXTURE_EXPIRED` | Lot de recette qui expire dans les 30 jours | Repousser la date du lot de démo (geste relu) |
| `RECETTE_REPAIR_NOT_SETTLED` | Une transaction réparée a fini annulée ou terminée au lieu d'être réglée | Inspecter la livraison et le ledger avant toute nouvelle recette |
| `RECETTE_CALL_FAILED` | Callable refusé ; le message porte sa raison (par exemple acheteur sans fonds pour sa part de frais, licence) | Selon le message |

**Depuis la v3.4 (REQ-3-RECETTE-04)**, une lecture préalable refuse **avant toute écriture métier** ce qui est **déjà en cours** : `RECETTE_FOREIGN_INFLIGHT`, `RECETTE_INCONSISTENT`, `RECETTE_REPAIR_UNSUPPORTED` (transaction de recette dont l'état ne se reprend pas), et `RECETTE_FEE_CHANGED` **pour une transaction déjà acceptée**. Quand elle passe, la sortie montre `✓ recette: pre-check before any write: X to cancel, Y to complete`. Restent refusés **après** des écritures métier :

- **un frais de ville modifié alors que rien n'est en cours.** La recette ne lit pas `system_config` : elle ne voit le nouveau frais qu'après l'acceptation de la vente fraîche (`RECETTE_FEE_CHANGED`). À ce moment, le portefeuille acheteur a pu être complété, le lot vendeur est publié, les fonds de la vente sont déduits, et une transaction acceptée au nouveau frais reste en place. Elle bloque les recettes suivantes (refus avant écriture, cette fois) jusqu'à son règlement à la main ou la mise à jour relue de `courierFees`. D'où le point 3 de §G ;
- une transaction apparue après la lecture préalable (résiduel du contrat, quelques secondes) ;
- les refus qui suivent la réparation : `RECETTE_FUNDS_HELD`, `RECETTE_STOCK_RESERVED`, `RECETTE_REPAIR_NOT_SETTLED`, et ceux des ventes.


## F. Exécution du 06/12/2026 (André, Cloud Shell + interface GitHub)

Compte gcloud : `ebongueandre@gmail.com` (connexion `gcloud auth login` dans Cloud Shell). Projet `mediexchange-staging`, numéro `761704056322`.

**Partie A (lecture).**

- A1 : le compte `mediexchange-staging@appspot.gserviceaccount.com` existe → décision 2 appliquée.
- A2 : le compte d'exécution `761704056322-compute@` porte `roles/editor` (défaut Google), `cloudbuild.builds.builder`, `eventarc.eventReceiver`, `run.invoker`. Non modifié ; constat à traiter avant la prod.
- A3 : bucket `gcf-v2-sources-761704056322-europe-west1`, versionnage actif.
- A4 : la politique de nettoyage `firebase-functions-cleanup` (7 jours) existe déjà sur `gcf-artifacts` → la commande `setpolicy` de la décision 3 n'a **pas** été lancée.
- A5 : les six secrets attendus, ni plus ni moins.
- A6 : `run.services.getIamPolicy` dans `cloudfunctions.developer` (pas `setIamPolicy`) ; `firebase.clients.get` dans `firebasehosting.admin` ; `rulesets.test` dans `firebaserules.admin` ; `datastore.databases.getMetadata` dans `datastore.indexAdmin` et `datastore.user`. **Aucun rôle ne contient de permission `generateServiceIdentity`.**
- A7 : ni pool, ni compte `deployer-ci`, ni rôle `deployerCiExtra` avant exécution.
- A8 (ajoutée) : `list-testable-permissions` filtré sur `generateServiceIdentity` → **vide**. Le nom de la permission reste inconnu (constat 5) : à lire dans l'erreur du premier passage s'il échoue sur ce point.

**Partie B (mutations), exécutée telle qu'écrite**, plus la liaison `serviceAccountUser` sur `@appspot` (décision 2) et `--format=none` sur les liaisons (affichage seulement). Vérifié ensuite :

- rôles projet du compte : les 7 rôles prédéfinis de B3 + `projects/mediexchange-staging/roles/deployerCiExtra` (5 permissions : `firebase.clients.get`, `firebase.projects.get`, `resourcemanager.projects.get`, `run.services.getIamPolicy`, `run.services.setIamPolicy`) ;
- `workloadIdentityUser` accordé au seul `principalSet://…/github-deploy/attribute.environment/staging` ;
- fournisseur `github` ACTIVE, condition identique à B1 ;
- bucket des sources : deux liaisons au compte (lecture objets, lecteur historique du bucket) ;
- P7 : `keys list --managed-by=user` → `Listed 0 items`.

**Partie C (GitHub)**, relue par l'API le 06/12 :

- environnement `staging` : `required_reviewers` = crepmaster, `prevent_self_review: false` ; `deployment_branch_policy` = règles personnalisées, une seule : branche `main` ; **P8 : `can_admins_bypass: true`** (valeur par défaut, laissée telle quelle) ;
- variables d'environnement `WIF_PROVIDER` et `WIF_SERVICE_ACCOUNT` conformes à C.2 ;
- six secrets `PHARMAPP_RECETTE_*` présents (valeurs non lisibles) ;
- six variables de dépôt `PHARMAPP_STAGING_*` présentes, formes contrôlées (clé `AIza…`, `appId` `1:761704056322:web:…`, `senderId` = numéro du projet). Les `PHARMAPP_PROD_*` attendent le L4 prod.

**Écarts et faits à retenir.**

1. Le projet staging n'a **qu'une application web** (`staging-recette`) : l'app et l'admin reçoivent la même configuration, comme au déploiement de septembre. Une application admin séparée est une décision pour la prod.
2. Les mots de passe des trois comptes de recette ont été **reposés** par l'API Identity Toolkit (`accounts:update`, jeton d'André), aucun n'étant connu. Les adresses sont en `@example.com` : la réinitialisation par e-mail de la console ne fonctionne pas pour ces comptes. Un mot de passe intermédiaire du vendeur est apparu dans une capture et a été remplacé aussitôt ; seul le dernier est dans le secret.
3. Une première saisie de `PHARMAPP_STAGING_ADMIN_SENDER_ID` avait perdu son premier chiffre ; corrigée et relue.

**Reste avant P2** *(état du 06/12, soldé)* : fusion dans `main` de la branche portant `deploy.yml` (la condition B1 n'accepte que `deploy.yml@refs/heads/main`), puis `MIN_DEPLOYER_SHA` posé sur `main` (le job `gate` refuse tant qu'il vaut `null`), puis le premier passage selon §E.

**Suite (mise à jour du 20/12/2026).** Branche fusionnée le 08/12 (PR #11) ; `MIN_DEPLOYER_SHA` posé le 08/12 (PR #12), relevé à `55db22a4` le 20/12 (PR #19). **P2 passé le 19/12** au SHA `1e23c900` (runs #7 preflight, #8 expand, #10 recette, #11 contract, #12 verify ; le run #9 a été refusé `RECETTE_FOREIGN_INFLIGHT`, conformément au §E). Nouveau cycle complet le 20/12 au SHA `419f11b9` (runs #13 à #17), après le relèvement du plancher. Aucun refus de permission IAM rencontré : le nom de permission `generateServiceIdentity` n'a pas eu à être lu.

## G. Contrôle des données avant la recette (REQ-3-DATA-01 : facultatif en staging, sauf le point 3)

Lecture seule, par André, dans la console Firebase du projet `mediexchange-staging` (Firestore). En staging, ce contrôle est **facultatif** (REQ-3-DATA-01) : pour ce qui est déjà en cours, la garde est dans le code (REQ-3-RECETTE-04), et un refus ne coûte qu'un dispatch et une approbation. **Exception : le point 3 est obligatoire avant chaque recette** (REQ-3-DATA-01, v3.4) : le code ne le garde qu'après des écritures métier (§E). S'il est fait, consigner la date et le résultat de chaque point.

Comptes de recette : pharmacies `demo-ordre-2026-09-28-seller` et `demo-ordre-2026-09-28-buyer`, coursier `demo-ordre-2026-09-28-courier`.

1. **`exchange_proposals`** en `pending` ou `accepted` : aucune n'associe une pharmacie de recette à une pharmacie hors recette. Si une telle proposition existe, la rejeter ou l'annuler à la main avec le compte concerné (§E, `RECETTE_FOREIGN_INFLIGHT`).
2. **`deliveries`** ni `delivered` ni `cancelled` : aucune ne concerne le coursier ou une pharmacie de recette sans proposition de recette acceptée.
3. **Frais de livraison de la ville de recette** (`system_config/main`, `citiesByCountry.GH.<ville des pharmacies de recette>`) : `deliveryFee` = 20 (achat, 20 GHS) ; `exchangeFee` = 24, ou absent (le serveur prend alors 20 × 1,2 = 24 GHS pour l'échange, `resolveCourierFee`). Une autre valeur donne `RECETTE_FEE_CHANGED` après l'acceptation de la vente fraîche, fonds déduits (§E) : point **obligatoire** avant chaque recette.
4. **Lots de recette** (`pharmacy_inventory`, marqueur `demoFixture`) : expiration à plus de 30 jours. Sinon `RECETTE_FIXTURE_EXPIRED` (§E).

Avant les phases de données de la **prod** (étape 4), ce contrôle est **obligatoire** ; sa liste sera écrite dans le contrat de l'étape 4.
