# Contrat — Étape 3 : déploiement contrôlé étendu à la production via GitHub Actions

- **Statut** : **FIGÉ v3.6 — 20/12/2026, par André.** Aucune ligne de code ni aucune ressource GCP/GitHub ne doit être créée sans un go explicite d'André, distinct du gel (hors L0, réalisé par André lui-même). Toute modification ultérieure de ce contrat exige un nouveau gel.
- **Historique** :
  - v1 (03/12) : « non gelable », 3 BLOQUANTS, 14 MAJEURS, 9 MINEURS.
  - v2 (03/12) : structure réécrite ; round 2 : « gelable après corrections », 1 BLOQUANT (N1), 7 MAJEURS (N2-N8 + points c, e), mineurs.
  - v3 (03/12) : corrections du round 2 et décisions D6-D8 d'André ; round 3 : « gelable après corrections », 7 MAJEURS (V3-1 à V3-7), 7 MINEURS, sans changement de structure.
  - v3.1 (03/12) : corrections du round 3 ; round 4 (vérification ciblée) : « gelable après corrections », 8 MAJEURS (M1-M8), 9 MINEURS, sans changement de structure.
  - v3.2 (03/12) : corrections du round 4. Traitement de chaque constat en annexe A.
  - v3.3 (20/12, gel André) : consigne les amendements validés depuis v3.2 — Précision L5 sous REQ-3-RECETTE-02 (04/12, `9b90c831`) ; fusion du lot dans `main` avant P2 (06/12, §8 point 4) ; D13 et note P0a (19/12, `543ea437`) ; exception `build` à REQ-3-RUN-01 et REQ-3-CI-01 (20/12).
  - v3.4 (20/12, gel André) : REQ-3-RECETTE-04 (refus avant écriture) et preuve P15 ; REQ-3-DATA-01 (contrôle de lecture des données par André avant une phase qui écrit des données métier), obligatoire avant les phases de données de la prod, facultatif avant la recette staging sauf le point 3 (frais de la ville), obligatoire.
  - v3.5 (20/12, gel André) : D14 (documents d'autorité de `docs/` et consignes d'agents sous `CODEOWNERS`, choix d'André après la revue du lot) ; L0 et annexe B étape 8 mis à jour en conséquence ; preuve P16 (`CODEOWNERS` effectif) ; correction de deux affirmations fausses (l'interdiction d'agir sur github.com n'est écrite ni dans `CLAUDE.md` ni dans `AGENTS.md`) ; constat du 20/12 sous A4 (aucun `CODEOWNERS` avant ce lot).
  - v3.6 (20/12, gel André) : D15 remplace l'exception `/docs/**` de D9 et la liste de D14 : `CODEOWNERS` = `* @crepmaster`, sans exception (choix d'André après la 2e revue du lot : contournement de D14 par la casse reproduit, documents « source of truth » de `docs/` restés sans propriétaire) ; L0, A4, A10, annexe B étape 8 mis à jour ; P16 renforcée ; `AGENTS.md` à créer, pas à compléter.
- **Base** : `main` @ `4d3ba293` (fusion de la démo, PR #9). Dépôt `crepmaster/pharmapp`, **public**.
- **Prolonge** : [ADR-002](../adr/ADR-002-consolidated-deployment-surface.md). Ses décisions gelées restent en vigueur sauf mention contraire : exécution sans shell, CLI Firebase locale épinglée, phases distinctes, preuve distante, aucune commande sans projet explicite.
- **Feuille de route** : 1 fusion ✅, 2 sécurité ADC ✅, **3 ce contrat**, 4 reset prod + config GH/Accra + premier déploiement prod, 5 facturation, 6 cutover argent réel, 7 zones/transporteur.

## 1. Décisions d'André

| ID | Décision | Date |
|---|---|---|
| D1 | La production ne se déploie **que** depuis GitHub Actions, authentifiée par Workload Identity Federation (WIF). Aucune identité de production stockée sur un poste. | 03/12 |
| D2 | Staging se déploie **aussi** depuis GitHub Actions. Un seul chemin ; staging sert de répétition. | 03/12 |
| D3 | Approbateur du déploiement prod : **André seul**. | 03/12, confirmé explicitement |
| D4 | Les fonctions présentes en prod et absentes de `main` sont supprimées, sur liste nominative figée avant toute action. | 03/12 |
| D5 | L'étape 3 ne fait **aucune mutation applicative ni de données** sur la prod. Seules mutations prod autorisées : les mutations **IAM** listées nominativement en §3.3. Le premier déploiement prod a lieu à l'étape 4. | 03/12, précisé en v2 |
| D6 | Les agents (Claude Code, Codex) travaillent sous un **compte GitHub distinct**, `paulerenee` (double authentification activée), collaborateur **Write** de `crepmaster/pharmapp`. Aucun identifiant du compte `crepmaster` ne reste sur le poste. | 03/12, remplace le « jeton limité à son nom » |
| D7 | André approuve les déploiements prod **uniquement depuis l'application GitHub Mobile**. Les agents n'agissent jamais sur github.com par le navigateur (extension Chrome, contrôle d'écran). | 03/12 |
| D8 | Toute PR qui touche les chemins sensibles (`CODEOWNERS`) exige l'approbation d'André avant fusion. | 03/12 |
| D9 | `CODEOWNERS` couvre tout le dépôt sauf `/docs/**`, donc toute PR de code des agents attend l'approbation d'André. Exception supprimée par D15. | 03/12 |
| D11 | claude.ai/code (sessions cloud) reste relié au compte **`crepmaster`**, pour garder l'accès aux autres dépôts privés d'André. Exception assumée à D6, conséquences écrites en §2.4-21d et A9 ; compensations : GHA-06 (approbation aussi sur `staging`) et P0c. | 03/12, option B choisie contre la recommandation A (ajouter `paulerenee` aux autres dépôts) |
| D12 | Configuration web Firebase des deux projets lue depuis des **variables de dépôt GitHub** (option A), jamais versionnée. Saisie par André. | 03/12 |
| D10 | **Non retenu** : `crepmaster` reste connecté à github.com dans le profil Chrome où agit l'extension Claude in Chrome. Résiduel écrit en A10 ; les approbations prod et staging se font depuis GitHub Mobile (D7). | 03/12, refus de la recommandation |
| D13 | **Écart à D6, maintenu par André** : l'outil `gh` du poste garde un jeton du compte `crepmaster` (OAuth « GitHub CLI », portées `gist`, `read:org`, `repo`, `workflow`). Règle d'usage : **présent, jamais utilisé**. Le compte actif de `gh` est `paulerenee` ; aucun agent n'utilise le jeton `crepmaster` (ni push, ni PR, ni dispatch, ni approbation, ni fusion) ; les fichiers `.github/` restent poussés par André depuis Cloud Shell ; avant chaque `git push` ou création de PR, l'agent vérifie `gh api user` = `paulerenee`. Constat et conséquences en A11. | 19/12, option « présent, jamais utilisé » |
| D14 | **Remplacée par D15 (v3.6).** **Resserre l'exception de D9.** Sous `/docs/**`, restent sous `@crepmaster` les documents qui font autorité : `/docs/release/`, `/docs/adr/`, `/docs/specs/`, `/docs/orchestrator_sprints/`, `/docs/ACTIVE_DOCS.md`, ainsi que `/docs/CODEOWNERS`. Les consignes d'agents `**/AGENTS.md` et `**/CLAUDE.local.md` rejoignent `.claude/` et `**/CLAUDE.md`, à toute profondeur. Le reste de `docs/` (archives, images, notes) reste sans propriétaire. Motif (revue du lot `CODEOWNERS`, 20/12) : les règles D6, D7 et D13 ne sont écrites que dans ce contrat ; sans propriétaire, un agent pourrait les réécrire par une PR qui ne demande aucune revue, et les agents suivants les liraient comme gelées. | 20/12, après la revue du lot |
| D15 | **`CODEOWNERS` = `* @crepmaster`, sans aucune exception** : toute PR, documentation comprise, attend l'approbation d'André. Remplace l'exception `/docs/**` de D9 et la liste de D14. Motif (2e revue du lot, 20/12) : (1) GitHub compare les chemins en tenant compte de la casse, Windows non : un fichier sans propriétaire `docs/Release/C.md` écrase `docs/release/C.md` sur le poste après un simple `git pull`, sans avertissement (reproduit le 20/12) ; (2) `docs/ACTIVE_DOCS.md` déclare « source of truth » environ 26 fichiers que D14 laissait sans propriétaire, dont le contrat F-BLOC2-P2, `SEC-001` et un runbook de suppression de données ; (3) le dépôt est personnel : GitHub ne permet pas d'y restreindre qui fusionne, donc `paulerenee` pouvait fusionner seul une PR sans propriétaire. Coût accepté : André approuve aussi les PR de documentation ; il fusionne déjà toutes les PR. Tout chemin laissé sans propriétaire rouvre (1). | 20/12, après la 2e revue du lot |

## 2. État constaté (vérifié dans le code et sur GitHub le 03/12/2026)

### 2.1 Circuit actuel
1. `scripts/deployChecks.mjs:15` — `ALLOWED_PROJECT = "mediexchange-staging"` ; `checkProject` (l.86-92) refuse tout autre projet.
2. Constantes staging codées en dur, inventaire complet :
   - `scripts/deploy-staging.mjs` : sites (l.374-375, 577-578, 611, 653-662), dart-defines `USE_STAGING`/`STAGING_*` (l.412-416), endpoint santé (l.496), document de preuve `deployment_proofs/staging-functions-expand` (l.482) ;
   - `scripts/deployRemoteProof.mjs` : `PROJECT` (l.7), liste blanche des sites Hosting (l.144), **exigence `SANDBOX_ENABLED === "true"` sur chaque fonction dès qu'un hash est attendu (l.178-179)** ;
   - `scripts/deployChecks.mjs` : `proof.project` (l.407), regex `rollbackSnapshot` (l.422), `checkWebSdkConfig` (l.466-468), cibles Hosting (l.474-480), nom `.env.mediexchange-staging` (l.487-493), regex `projects/mediexchange-staging/rulesets` (l.499) ;
   - `functions/scripts/lib/demoFixtures.mjs:2`, `functions/scripts/rehearseOrdreStaging.mjs:237`.
3. La phase `contract` exige un reçu local `.deploy/recette-<sha8>.json` (`deploy-staging.mjs:524-527`) produit par `rehearseOrdreStaging.mjs`, qui lit `functions/.demo-backups/credentials.json` et `accounts.json`, `.deploy/staging-web.env.json`, s'authentifie par `applicationDefault()` (l.51) et garde ses points de reprise dans des fichiers locaux (l.43-49, 57-63).
4. Authentification : `applicationDefault()` (`deploy-staging.mjs:480`) ; la CLI des phases mutantes hérite de **tout** `process.env` (`deployRunner.mjs:232`, `runFirebase` l.329 sans `env`).
5. Fichiers git-ignorés requis : `functions/.env.mediexchange-staging` (`.gitignore:82`), `pharmapp_unified/lib/firebase_options.dart` et `admin_panel/lib/firebase_options.dart` (`.gitignore:76`), `.deploy/` (`.gitignore:121`).
6. `deploy-staging.mjs` s'exécute au chargement et termine par `process.exit` : l'orchestration n'est pas injectable, donc pas testable par espion.
7. Exige HEAD == pointe distante de la branche au début (l.242-245) et **après les mutations** (l.618-625).
8. `firebase.json:4` n'ignore pas `.env*` : les `.env.*` sont dans le zip envoyé et dans l'empreinte Functions (`deployArtifact.mjs:52-55`, comparée au zip distant `deployRemoteProof.mjs:181`).

### 2.2 firebase-tools 15.24.0 (lecture de source)
9. En `--non-interactive` sans `--force`, `deploy --only functions` **s'interrompt** si des fonctions distantes n'existent pas en local (`lib/deploy/functions/prompts.js:55-71`). Que ce soit après l'envoi des sources est plausible mais **non vérifié**.
10. En `--non-interactive`, les mises à jour jugées dangereuses sont **sautées sans erreur** (`prompts.js:88-104`).
11. `firestore:indexes` en non-interactif ne supprime pas les index orphelins.
12. `FUNCTIONS_EMULATOR` n'est pas une clé réservée des fichiers `.env` (`lib/functions/env.js:19-40`).

### 2.3 Sécurité applicative
13. **Défaut existant, quatre sites exportés et deux fichiers morts** (vérifié) : le sandbox s'active sur `FUNCTIONS_EMULATOR=true`, clé qu'un `.env` peut porter (§2.2-12) :
    - `functions/src/lib/sandboxGate.ts:94` (avec `SANDBOX_ENABLED=true`) ;
    - **sans passer par `sandboxGate`, sur `FUNCTIONS_EMULATOR` ou `SANDBOX_ENABLED`** : `functions/src/index.ts:1011` (crédit/débit sandbox), `sandboxSubscriptionSuccess.ts:52` (octroi d'abonnement), `sandboxAdvanceWithdrawal.ts:38`. Ils ne sont protégés qu'indirectement, par `assertSandboxAllowedForProject()` appelé au chargement d'autres modules (ex. `completeExchangeDelivery.ts:38`) ;
    - même motif dans `devCredit.ts:26` et `devSubscription.ts:23`, **non exportés** par `index.ts` (code mort, non déployé).
    Une prod déployée avec `FUNCTIONS_EMULATOR=true` ouvrirait les quatre premiers sites.
14. `firestore.rules:605-607` : refus par défaut ; `deployment_proofs` n'a pas de règle propre, illisible par les clients.
15. Init web prod non exercée par staging : staging est construit avec `USE_STAGING=true` ; la prod passe par `DefaultFirebaseOptions` (`firebase_options.dart`, git-ignoré, pas de gabarit dans `pharmapp_unified/lib`). De plus, `kUseStaging` (`shared/lib/config/build_flags.dart:21`, 15 occurrences) est **aussi un drapeau de comportement** : preuve de livraison (`active_delivery_screen.dart:174, 521, 568, 697`), `exchange_status_screen.dart:400, 439`, `courier_journey_controls.dart:15`, URL Functions (`authenticated_http_service.dart:32-34`). Piège : `FIREBASE_PROJECT_ID` désigne aujourd'hui le projet **émulateur**, avec la valeur par défaut `'demo-pharmapp'` (`pharmapp_unified/lib/main.dart:31`, `admin_panel/lib/main.dart:33`) : une définition oubliée retombe en silence sur l'émulateur. Constantes prod en dur présentes dans les builds staging : `pharmacy_main_screen.dart:1098` (`callbackUrl`), `firebase_config_validator.dart:34`.

### 2.4 GitHub
16. Dépôt **public** : journaux d'Actions et artefacts lisibles par tous.
17. Protection de `main` : PR obligatoire, **0 approbation**, `enforce_admins: true`, force-push interdit, checks `functions-tests` et `firestore-rules`.
18. Aucun environnement GitHub. Jeton par défaut des workflows : `read`, `can_approve_pull_request_reviews: false`.
19. Poste (avant L0) : `gh` connecté au compte d'André avec un jeton OAuth de portée `repo`, qui permet de déclencher un workflow et d'approuver un déploiement en attente ; `git` utilisait Git Credential Manager. Le 03/12, un jeton fine-grained limité a remplacé le jeton OAuth et `gh auth setup-git` a été appliqué ; il sera lui-même remplacé par le jeton de `paulerenee` (L0).
20. Le poste expose aux agents la session Chrome d'André (extension Claude in Chrome) et le contrôle d'écran : une approbation dans le navigateur n'est pas une frontière (D7).
21. Secret scanning et push protection GitHub **activés** sur le dépôt. `.husky/pre-commit` ne lance que `validate:fast` (aucun contrôle de secrets) ; `core.hooksPath` peut pointer vers **un autre checkout** (constaté dans le worktree `pharmapp-demo-merge`) et `--no-verify` le contourne : le pre-commit n'est pas une frontière.
21b. Suivis par git et exécutés ou livrés : `node_modules/` racine (561 fichiers), `package-lock.json` racine, `.claude/` (définitions d'agents, un `settings.local.json`), `CLAUDE.md`, `pharmapp_unified/CLAUDE.md`. `AGENTS.md` **n'est pas suivi** (vérifié par `git ls-files`) : sa création éventuelle (§8.6) passe sous `CODEOWNERS`.
21d. Application GitHub « Claude » (Anthropic), installée sur le compte `crepmaster`, accès limité à 7 dépôts dont `pharmapp` (constaté le 03/12). Permissions : lecture sur alertes Dependabot, administration, statuts, files de fusion, métadonnées ; **lecture et écriture sur actions, checks, code, discussions, issues, pull requests, création de dépôts, hooks de dépôt et workflows**. claude.ai/code y est relié par le compte `crepmaster` (D11). Une session cloud agit donc au nom d'André, dans la limite de ces permissions : elle peut, en principe, **approuver une PR au nom de `crepmaster`** (ce qui satisfait `CODEOWNERS`), lancer, relancer ou annuler des runs (un dispatch qu'elle lance porte `actor = crepmaster` et passe la condition WIF `actor_id`), et pousser des workflows sur des branches. Qu'elle puisse approuver un déploiement en attente d'environnement n'est **pas établi** (la permission Deployments ne figure pas dans la liste) : P0c le vérifie. Application « ChatGPT Codex Connector » : installée sur `crepmaster`, **accès à `pharmapp` maintenu par décision d'André, qui en prend la responsabilité** (03/12). Ses permissions et le compte relié côté ChatGPT **n'ont pas été relevés** : par prudence, elle est traitée comme l'application Claude (A9), c'est-à-dire capable d'agir au nom d'André.
21c. Rôle Write (de mémoire, à vérifier) : relancer, annuler et supprimer des runs, supprimer des artefacts, créer des déploiements et statuts ; **pas** de modification de la protection de branche, des environnements ni des secrets.

### 2.5 Prod
22. `.firebaserc` : alias `prod` → `mediexchange` ; cibles Hosting `app-mediexchange` et `mediexchange-76872`.
23. Inventaire des fonctions prod : **non connu à ce jour** (le chiffre « 42 » date de mai). Établi à l'étape 4.

## 3. Périmètre

### 3.1 Lots

- **L0 — Frontière d'identité GitHub (D6, D7, D8)**, réalisée par André (procédure en annexe B) :
  - `paulerenee` collaborateur **Write** (jamais Maintain/Admin) ;
  - jeton de `paulerenee` : fine-grained (Contents RW, Pull requests RW) si GitHub l'autorise pour un dépôt dont il n'est que collaborateur, sinon classique avec la **seule** portée `repo` (jamais `workflow`, `admin:*`, `delete_repo`) ; sans `workflow`, ce compte ne peut pas modifier `.github/workflows/` ;
  - ce jeton sert à `gh` et à `git` sur le poste ; aucun identifiant `crepmaster` ne reste (jeton fine-grained du 03/12 supprimé, OAuth « GitHub CLI » et « Git Credential Manager » révoquées, entrées `git:https://github.com` effacées du gestionnaire Windows) ;
  - les GitHub Apps installées sur le dépôt (dont tout connecteur Codex) sont passées en revue ;
  - fichier `.github/CODEOWNERS` : `* @crepmaster` **sur tout le dépôt, sans aucune exception** (D15, v3.6). L'exception sans propriétaire `/docs/**` (D9) et la liste de documents repris de D14 (v3.5) sont abandonnées : un chemin sans propriétaire se contourne par la casse sur le poste Windows, et des documents « source of truth » vivent partout dans `docs/` (motif écrit en D15). Coût accepté : toute PR de documentation attend aussi l'approbation d'André. Ce qui reste vrai de l'ancien résiduel : aucun fichier de `docs/` n'est exécuté par la CI, un hook, un script npm ou le déploiement ; seuls des tests de `scripts/deploySurface.test.mjs` le lisent : recherche de commandes de déploiement interdites, contrôle des bannières, présence d'un fichier archivé (revue du lot, 20/12). Motif (round 3, V3-4) : le code livré en prod est partout (`pharmapp_unified/`, `admin_panel/`, `shared/`, `functions/`), de même que ce qui s'exécute au déploiement (`node_modules/` racine suivi, lockfiles, `.gitattributes`, `.husky/`) et les consignes des agents (`.claude/`, `CLAUDE.md`, `AGENTS.md`). **Conséquence : toute PR des agents, documentation comprise, attend l'approbation d'André** (D9 actée le 03/12, étendue par D15 le 20/12). Protection de `main` : « Require review from Code Owners », `dismiss_stale_reviews` ;
  - **déconnexion de `crepmaster` de github.com** dans tout navigateur du poste accessible aux agents (profil Chrome où l'extension Claude in Chrome est active) ; André utilise GitHub Mobile, ou un **profil Chrome distinct sans aucune extension d'agent** (D10 **non retenu** par André : la session reste ouverte, résiduel A10) ; les agents ont en outre interdiction d'agir sur github.com (consigne écrite dans ce contrat, D7 ; constat du 20/12 : elle n'est pas dans `CLAUDE.md`, et `AGENTS.md` n'existe pas dans le dépôt ; la PR de documentation la reporte dans `CLAUDE.md` et **crée** `AGENTS.md`).
- **Résiduels assumés de L0** :
  - `paulerenee` peut déclencher ou **relancer** `deploy.yml` (rôle Write) : sans effet grâce aux conditions `actor_id` et `run_attempt` de IAM-04 (refus STS) ; il ne peut pas approuver (seul André est reviewer de `production`) ;
  - `paulerenee` peut **annuler** un run en cours, y compris un `expand` prod après l'approbation : la prod reste à moitié déployée, retour par RB-01 ;
  - `paulerenee` peut supprimer des runs et artefacts et créer des déploiements : PROMO-02/04 ne s'y fient pas seuls (recoupement public, filtre `creator`).
- **L1 — Orchestration injectable et profils.**
  - `scripts/deployProfiles.mjs` : deux profils **constants et versionnés**, `staging` et `prod`. Chaque profil fixe : `projectId`, sites Hosting, dart-defines Flutter, endpoint santé, identifiant du document de preuve, liste blanche des clés `.env` et valeurs exigées, phases autorisées, `allowedDeletions`, exigence de recette.
  - Toutes les constantes de §2.1-2 passent par le profil, `deployRemoteProof.mjs` compris (l'exigence `SANDBOX_ENABLED` devient « valeur exigée par le profil » : `true` en staging, **absente** en prod).
  - `deploy-staging.mjs` devient `scripts/deploy.mjs` : un point d'entrée mince qui appelle `runDeploy({ profile, phase, deps })`, où `deps` injecte le lanceur de CLI, l'Admin Firestore, le client distant, `git` et l'horloge. C'est ce qui rend P1 possible.
- **L2 — Point d'entrée.** `npm run deploy -- <phase> --project=<id>`. `deploy:staging` est retiré. Toute phase autre que `preflight` refuse de tourner hors du workflow attendu (§4.2, garde-fou contre l'erreur, pas frontière de sécurité).
- **L3 — Workflow `deploy.yml`**, `workflow_dispatch` seul (entrées `project`, `phase`). **Une exécution = une phase.** Deux jobs par exécution (§4.3) : `build` sans identité, `deploy` avec identité.
- **L4 — WIF et comptes de service** (§3.3, §4.1).
- **L5 — Recette staging** comme phase à part entière, avec réensemencement et reprise (§4.5).
- **L6 — Configuration Functions versionnée** : `functions/.env.mediexchange-staging` et `functions/.env.mediexchange` deviennent **suivis par git** (exceptions dans `.gitignore`), ne contiennent **que** des clés de la liste blanche du profil, et **aucun secret**. Tout secret futur passe par Secret Manager (étape 6). La liste blanche est contrôlée par le job `ci.yml` sur toutes les branches et PR, **après** la poussée (dépôt public), et par le pre-commit `.husky`, contournable (§2.4-21). **Le seul contrôle avant publication est la push protection GitHub**, limitée aux motifs de secrets qu'elle reconnaît. Résiduel écrit : une clé poussée par erreur est publique dès la poussée ; toute clé poussée est **révoquée et remplacée**, jamais seulement retirée du dépôt.
- **L7 — Correctif sandbox** (§2.3-13) : `devCredit.ts` et `devSubscription.ts` (non exportés) sont supprimés ; les quatre garde-fous restants passent tous par `sandboxGate` ; la seule condition d'activation devient `SANDBOX_ENABLED=true` **et** projet dans la liste exacte `["mediexchange-staging", "demo-pharmapp"]` (pas de joker `demo-*`). `FUNCTIONS_EMULATOR` n'active plus rien. Toutes les occurrences de `FUNCTIONS_EMULATOR` dans `functions/src` (tests compris) sont migrées. Tests à l'appui (P10).
- **L8 — Séparer initialisation et comportement côté Flutter** :
  - initialisation Firebase unique pour l'app et l'admin, paramétrée par dart-defines `PHARMAPP_FIREBASE_PROJECT_ID`, `PHARMAPP_FIREBASE_API_KEY`, `PHARMAPP_FIREBASE_APP_ID`, `PHARMAPP_FIREBASE_SENDER_ID` (préfixe propre, pour ne pas hériter des défauts existants comme `'demo-pharmapp'`, §2.3-15) ; URL Functions et `callbackUrl` dérivées du projet ; import de `firebase_options.dart` retiré ;
  - comportement démo sous un drapeau distinct `SANDBOX_UX`, vrai en staging seulement ; inventaire et reclassement des 15 usages de `kUseStaging` ; `firebase_config_validator.dart` accepte les deux projets ;
  - conséquence assumée : les chemins UX gardés par `SANDBOX_UX` (preuve de livraison…) ne sont exercés qu'en prod ; ils sont listés dans le rapport de L8 et couverts par tests de widgets.
- **L8b — Identité réellement utilisée par l'app** :
  - définitions d'initialisation renommées `PHARMAPP_FIREBASE_*`, **sans valeur par défaut**, refus au démarrage si l'une est vide ; `kUseEmulator` reste une troisième branche explicite (fin du repli silencieux sur `demo-pharmapp`) ;
  - un fichier `build/web/build-info.json` (projet, SHA, profil) est écrit au build **et** l'app expose à l'exécution le `projectId` de l'objet `FirebaseOptions` réellement passé à `initializeApp` (attribut de page ou journal lisible) ;
  - `verify` compare les deux : le fichier seul atteste ce que le script a passé, pas ce que l'app utilise ;
  - méthode de lecture à l'exécution **fixée** : navigateur sans interface ouvrant l'URL publique servie, dans un **job séparé sans `id-token`** (Chromium et ses dépendances n'entrent pas dans le job qui porte l'identité), qui publie le `projectId` lu en artefact ; le job `verify` le compare. Un test de widget s'y ajoute mais ne vaut pas preuve.
- **L9 — Surface** : `deploySurface.test.mjs` étendu à `.github/workflows/` et `scripts/` ; motifs élargis (`npx firebase-tools deploy`, `node …firebase.js deploy`, `functions:delete`) ; le test « invocation plantée visant la production » est **réécrit** : seule `scripts/deploy.mjs` peut cibler `mediexchange`, via le profil.
- **L10 — Répétition complète sur staging** et preuves de §5.

### 3.2 Hors périmètre
- Tout déploiement applicatif ou écriture de données sur `mediexchange` (D5).
- Reset prod, configuration Ghana/Accra, inventaire et liste de suppressions prod : étape 4 (prérequis posés en §6).
- Secrets métier (Paystack live…) : étape 6.
- Applications mobiles.

### 3.3 Mutations IAM prod autorisées en étape 3 (liste fermée)
Exécutées par André depuis la Console ou Cloud Shell (pas d'ADC local) :
1. création du pool `github-deploy` et du fournisseur OIDC GitHub (condition §4.1) ;
2. création du compte de service `deployer-ci@mediexchange.iam.gserviceaccount.com` ;
3. liaison WIF → ce compte, restreinte à l'environnement `production` ;
4. rôles de ce compte établis en §4.1 ;
5. si choisi en §4.1 : compte d'exécution dédié des fonctions.

Toute autre mutation prod (versionnement du bucket des sources, journaux Data Access, APIs) est **reportée à l'étape 4**.

## 4. Exigences

### 4.1 Identités
- `REQ-3-IAM-01` — Un compte de service de déploiement par projet, aucun `roles/owner` ni `roles/editor`.
- `REQ-3-IAM-02` — Rôles : la liste est **déduite de la source** de firebase-tools pour chaque opération réellement appelée (`deploy` Functions/index/Rules/Hosting, `functions:delete`, `functions:list`, `apps:sdkconfig`), plus les lectures de `deployRemoteProof.mjs`, et **consignée avant** la répétition ; la répétition staging la confirme ; aucun ajout par tâtonnement en prod. Le compte staging reçoit en plus ce que la phase `recette` exige (écriture Firestore, lecture Auth). Le `preflight` de chaque profil vérifie ces permissions sur le projet cible (méthode exacte à confirmer : `testIamPermissions` ou équivalent documenté) ; **limite écrite** : une vérification au niveau projet ne voit ni `actAs` sur le compte d'exécution ni les droits au niveau du bucket, elle ne garantit donc pas que le déploiement passera.
- `REQ-3-IAM-03` — `actAs` : le compte de déploiement n'a `iam.serviceAccountUser` **que** sur le compte d'exécution des fonctions. Si le compte d'exécution par défaut porte Editor (à constater en étape 4), un compte d'exécution dédié à moindre privilège est créé à l'étape 4. **Écart accepté par André le 04/12/2026** : firebase-tools 15.24.0 refuse le déploiement Functions sans `actAs` sur `<projet>@appspot.gserviceaccount.com` quand ce compte existe (`lib/deploy/functions/checkIam.js:31-47`) ; le compte de déploiement reçoit donc aussi `iam.serviceAccountUser` sur ce compte s'il existe. À réexaminer pour la prod (L4 prod).
- `REQ-3-IAM-04` — Condition du fournisseur WIF de chaque projet, toutes obligatoires :
  `assertion.repository_id`, `assertion.repository_owner_id` (identifiants numériques immuables),
  `assertion.workflow_ref == 'crepmaster/pharmapp/.github/workflows/deploy.yml@refs/heads/main'`,
  `assertion.ref == 'refs/heads/main'`, `assertion.event_name == 'workflow_dispatch'`,
  `assertion.environment == 'staging'` (projet staging) ou `'production'` (projet prod),
  `assertion.run_attempt == '1'` : une **relance** est refusée, car lors d'une relance l'acteur reste celui du run d'origine (de mémoire, à vérifier) ; toute reprise se fait par un **nouveau** dispatch d'André ;
  `assertion.actor_id == '<identifiant numérique du compte crepmaster>'` : seul un déclenchement par André est accepté ; un `workflow_dispatch` émis par `GITHUB_TOKEN` (acteur `github-actions[bot]`) est refusé (ferme A5). **Confirmé le 04/12/2026** sur la documentation officielle (`docs.github.com/en/actions/reference/security/oidc`) : `actor_id`, `repository_id`, `repository_owner_id`, `workflow_ref`, `ref`, `event_name`, `environment` et `run_attempt` figurent dans les revendications du jeton. La documentation ne dit **pas** quel acteur porte une relance ; la clause `run_attempt` la refuse de toute façon. Valeurs relevées par l'API GitHub le même jour : `repository_id` = 1043977195, `repository_owner_id` = `actor_id` de `crepmaster` = 50635535.
- `REQ-3-IAM-05` — Aucune clé de compte de service (constaté en P6) ; si les projets relèvent d'une organisation GCP, la contrainte `iam.disableServiceAccountKeyCreation` est envisagée (à vérifier).
- `REQ-3-IAM-06` — **Le compte prod n'a aucun droit sur staging.** La promotion ne lit rien dans GCP staging (§4.4).

### 4.2 Garde-fou d'exécution
- `REQ-3-RUN-01` — Hors `preflight`, `scripts/deploy.mjs` refuse si `GITHUB_ACTIONS != true`, si `GITHUB_WORKFLOW_REF` n'est pas `crepmaster/pharmapp/.github/workflows/deploy.yml@refs/heads/main`, ou si l'environnement GitHub déclaré ne correspond pas au profil. Garde-fou contre l'erreur ; la frontière réelle est WIF + D6.
  - **Exception (v3.3, 20/12/2026)** : le stage `build` d'une phase est accepté dans **tout** workflow GitHub Actions (`GITHUB_ACTIONS == true`), sans condition sur `GITHUB_WORKFLOW_REF` ni sur l'environnement déclaré. Ce stage n'a aucune identité (refus `BUILD_HAS_IDENTITY`), ne fait aucun accès distant et s'arrête avant toute opération sur un projet. Il sert au job REQ-3-CI-01. Localement, seul `preflight` reste permis. Le stage `deploy` reste réservé à `deploy.yml` sur `main`.

### 4.3 Workflow
- `REQ-3-GHA-01` — Actions tierces épinglées par SHA complet. Aucun cache Actions (`setup-node` sans `cache:`, pas de cache Flutter) dans `deploy.yml`. SDK Flutter épinglé par version **et** somme de contrôle.
- `REQ-3-GHA-02` — `permissions` workflow : `contents: read`, `actions: read`, `deployments: read` (PROMO-02 ; nécessité exacte à vérifier). `id-token: write` **uniquement** sur le job `deploy`.
- `REQ-3-GHA-10` — **Entrées du dispatch** : `project` et `phase` en `type: choice` ; `sha` validé contre `^[0-9a-f]{40}$` dans le **premier step** du job `gate`. Toute entrée est transmise aux steps **par `env:`**, jamais par `${{ inputs.* }}` dans un `run:` (injection de commande). Contrôle statique dans `deploySurface.test.mjs` (P9) : aucun `${{ inputs.` ni `${{ github.event.inputs.` dans une ligne `run:`.
- `REQ-3-GHA-03` — Job `build` (sans identité, sans environnement GitHub) : `npm ci` des deux arbres, typecheck, tests, barrière, tests du déployeur, Rules, build Functions, builds web, empreintes. Produit un artefact : `functions/lib/`, dossiers `build/web` des deux sites, manifeste des empreintes. L'artefact **ne contient aucun secret** (dépôt public). La configuration web des deux projets (valeurs publiques, présentes dans tout bundle servi) est lue depuis des **variables au niveau du dépôt** GitHub (décision D12, 03/12) ; aucune de ces valeurs n'est versionnée, la règle de CLAUDE.md « clés API jamais committées » reste intacte.
- `REQ-3-GHA-04` — Job `deploy` (environnement GitHub = profil, `id-token: write`) :
  - fait `checkout` du SHA déployé ; tout fichier **suivi par git** vient du checkout, jamais de l'artefact. De l'artefact ne viennent que `build/web/` et le manifeste des empreintes. **Amendement L3 (validé par André le 04/12/2026)** : `functions/lib/` ne vient **pas** de l'artefact ; le job `deploy` le recompile depuis son propre checkout **avant** tout chargement, puis compare son empreinte à celle du manifeste (`ARTIFACT_MISMATCH`). Aucun code produit par le job `build` n'est donc exécuté avec l'identité ; un job `build` compromis ne peut provoquer qu'un refus ;
  - installe `tools/deploy` et `functions` avec `npm ci --ignore-scripts` ;
  - lanceur de sous-processus à **liste blanche** de variables d'environnement : jamais `ACTIONS_ID_TOKEN_REQUEST_TOKEN`/`_URL`, jamais `GITHUB_TOKEN` ; `HOME` et la configuration de la CLI vierges, pour qu'aucun utilisateur Firebase enregistré ne passe avant WIF.
- `REQ-3-GHA-05` — **Résiduel écrit honnêtement** : le job `deploy` exécute firebase-tools, le compilateur TypeScript (hook `predeploy`) et le code d'exécution des Functions avec ses dépendances (découverte des fonctions par la CLI, `runtimes/node/index.js:118-135`). Une dépendance compromise s'exécute donc avec accès au fichier d'identifiants WIF. Ce risque est **borné** par : lockfiles et `--ignore-scripts`, moindre privilège du compte (IAM-02/03), jetons fédérés de courte durée, approbation prod. **Constaté le 04/12/2026** dans le source de `google-github-actions/auth` v3.0.0 (SHA `7c6bc770…`) : le fichier `gha-creds-*.json` écrit à la racine de l'espace de travail contient en clair le jeton de requête OIDC et son URL ; quiconque le lit pendant le job peut obtenir des jetons OIDC GitHub **pour n'importe quelle audience**, pas seulement pour le fournisseur WIF. Depuis l'amendement GHA-04, le compilateur TypeScript tourne avec cette identité présente dans **toutes** les phases du job `deploy` (pas seulement `expand`). Retirer le hook ne réduirait presque rien (la découverte exécute le code) et toucherait `REQUIRED_PREDEPLOY` (`deployChecks.mjs:27-30, 328`) : il est conservé. **Second résiduel** : `build/web/` vient de l'artefact du job `build`, qui exécute `pub` et `npm` avec leurs scripts ; rien ne le lie à git. Il est borné par l'empreinte du manifeste, le contrôle distant `index.html` et le contrôle d'identité de L8b.
- `REQ-3-GHA-06` — Environnement `production` : approbateur requis André, politique de branche `main` seule, `prevent_self_review` laissé à `false` (André est à la fois celui qui lance et celui qui approuve ; c'est l'approbation depuis GitHub Mobile, D7, qui porte la garantie, pas la séparation des rôles). `can_admins_bypass` est relevé et consigné ; s'il vaut `true`, André, administrateur, peut passer outre l'approbation : résiduel écrit, sans effet sur WIF qui exige toujours l'environnement. Environnement `staging` : politique `main` seule, **approbateur requis André** (ajouté pour D11 : sans cela, une session claude.ai/code reliée à `crepmaster` déploierait staging sans intervention humaine). Coût : une approbation par phase staging, depuis GitHub Mobile. Prouvé par la sortie de `GET /repos/crepmaster/pharmapp/environments/{nom}` consignée.
- `REQ-3-GHA-07` — `concurrency` : **un groupe unique `deploy`** posé sur le **job `deploy`** (pas au niveau du workflow), `cancel-in-progress: false`. **Non vérifié, à prouver par essai pendant P2** : qu'un run prod en attente d'approbation ne bloque pas staging (ordre entre attente d'environnement et prise du groupe), et le sort d'un second job en attente dans le groupe (GitHub annule le job en attente le plus ancien quand un plus récent arrive). Mode opératoire tant que ce n'est pas prouvé : **un seul dispatch à la fois**. Les contrôles PROMO s'exécutent dans le job `deploy`, **après** l'approbation. Le verrou fichier reste pour les `preflight` locaux.
- `REQ-3-GHA-08` — Configuration web publique : voir GHA-03. Mots de passe des comptes de recette en **secrets** de l'environnement `staging`, injectés **seulement** dans le step de recette. Aucune valeur sensible en argument de commande. `redactSecrets` couvre en plus les jetons `ya29.`, les JWT et les mots de passe de recette.
- `REQ-3-GHA-09` — Le fichier d'identifiants écrit par l'action d'authentification Google est placé **hors** de l'espace de travail (ou git-ignoré et exclu des artefacts), sans quoi le contrôle « arbre propre » échoue.
- `REQ-3-CI-01` — `ci.yml` porte un job `deploy-build` qui exécute, à chaque push et pull request, le stage `build` de la phase `expand` du profil staging, dans les mêmes conditions que le job `build` de `deploy.yml` : Node 22 et Java 21 sans cache, SDK Flutter épinglé par la même version et la même somme de contrôle, mêmes variables de configuration web (D12), `PHARMAPP_DEPLOY_SHA` = commit testé. Permissions `contents: read`, ni `id-token`, ni environnement GitHub, aucun artefact publié. Un test de parité dans la suite du déployeur échoue si les deux jobs divergent : version et somme Flutter, versions Node et Java, commande de build, liste des variables. Résiduels : (1) une PR venant d'un fork peut ne pas recevoir les variables de dépôt (à vérifier) : le build refuse alors, en échec fermé ; (2) ce job ne remplace pas le `build` de `deploy.yml`, qui reste seul à produire l'artefact déployé.

### 4.4 Promotion staging → prod
- `REQ-3-PROMO-01` — Grâce à L6, l'arbre Functions empaqueté est **identique** pour les deux projets ; l'empreinte Functions d'un SHA est donc la même en staging et en prod.
- `REQ-3-PROMO-02` — `expand` prod est refusé sauf si, pour le **même SHA déployé** (PROMO-06), l'API GitHub (jeton du workflow, `actions: read`) montre des exécutions de `deploy.yml` sur `main`, événement `workflow_dispatch`, pour les phases staging `expand`, `recette`, `contract` et `verify`, telles que :
  - **identification de la phase et du SHA** : par le `run-name` du workflow, construit à partir des entrées (`deploy <project> <phase> <sha>`) et lu via `display_title` ; l'API des runs ne renvoie pas les entrées du dispatch ;
  - **acteur** : chaque run retenu a `actor.id` **et** `triggering_actor.id` égaux à l'identifiant numérique de `crepmaster`. C'est ce filtre qui porte : un dispatch staging par `paulerenee` (sans approbation) produit un run réel, et GitHub y crée lui-même un déploiement au nom du bot ;
  - **sélection** : pour chaque phase, on retient le **dernier run lancé par André** (par `run_started_at`), quelle qu'en soit l'issue ; s'il n'est pas en succès, la promotion est refusée (un `contract` échoué postérieur à un `contract` réussi bloque) ;
  - **environnement** : recoupé avec l'API Deployments, utilisée **seulement** comme lien environnement ↔ run. Elle n'atteste **pas** le SHA déployé (son `sha` est probablement `github.sha`, pointe de `main` au dispatch, et non l'entrée `sha` : à vérifier sur un vrai run) ;
  - **issue** : la **dernière tentative** (`run_attempt`) de chacune est en succès. Mode opératoire : **ne jamais relancer un run, toujours refaire un dispatch** (une relance échoue au WIF, IAM-04, et sa tentative en échec bloquerait la promotion) ;
  - **ordre** : par `run_started_at` de la dernière tentative, `expand` < `recette` < `contract` < `verify` ;
  - **empreinte** : chaque exécution staging publie un artefact `promotion-<phase>.json` (SHA, empreinte Functions) ; l'empreinte de chacun égale celle recalculée par le run prod. Je ne suis pas certain qu'une API REST lise les résumés de job : l'artefact est retenu à la place. Sa rétention doit couvrir l'attente de promotion (90 jours) ; un artefact expiré bloque la promotion (refaire le cycle staging).
- `REQ-3-PROMO-03` — Le résumé du run prod affiche le SHA, les liens des quatre exécutions staging et un lien de comparaison. **Ce résumé n'est pas le contrôle** : il est produit par le code contrôlé. Le contrôle humain du code de déploiement est fait **à la fusion**, par l'approbation d'André exigée par `CODEOWNERS` (D8). Avant d'approuver la prod, André ouvre en plus lui-même, dans GitHub Mobile, la comparaison `<dernier SHA prod>...<SHA déployé>` (URL construite par lui, pas fournie par le workflow).
- `REQ-3-PROMO-04` — Staging ne doit pas avoir bougé : le dernier `expand` staging **lancé par André** (quelle qu'en soit l'issue, toutes tentatives confondues) doit porter le SHA promu. Un `expand` échoué postérieur bloque la promotion. L'historique des runs étant supprimable par un collaborateur Write, ce contrôle est **recoupé avec l'état public de staging**, lisible sans aucun droit GCP : `https://mediexchange-staging.web.app/build-info.json` (L8b) doit porter le SHA promu. **Résiduel écrit** : les Functions staging n'exposent pas de version (`health` renvoie `ok`, `functions/src/index.ts:156`) ; ce recoupement ne couvre donc que Hosting. Un endpoint de version n'est pas créé dans cette étape. Un run lancé ou relancé par `paulerenee` n'entre jamais dans la sélection (filtre d'acteur PROMO-02) et échoue au WIF.
- `REQ-3-PROMO-05` — Hosting prod est **reconstruit** (paramètres différents) ; son empreinte est consignée et contrôlée à distance comme en staging. Son code d'initialisation est le même que celui exercé en staging (L8).
- `REQ-3-PROMO-06` — Entrée `sha` du workflow : le **code du workflow** vient toujours de `main` (`workflow_ref` contraint par WIF), le **code déployé** est le SHA passé en entrée, extrait par `checkout`. Ce SHA doit être un ancêtre de `main` (ou égal), vérifié par l'API GitHub (`compare`), et il doit être le même pour les cinq phases staging et les quatre phases prod d'une promotion. Le contrôle de dérive porte sur l'arbre extrait et ce SHA, jamais sur l'avancement de `main` pendant le déploiement. Le script de déploiement exécuté est **celui du SHA déployé** : une modification du script n'agit qu'après être passée par `CODEOWNERS` (D8) et par staging.
- `REQ-3-PROMO-07` — **Plancher du déployeur.** Un SHA ancien embarque un script plus ancien, dont les gardes peuvent être défectueuses ; le WIF ne le voit pas. Donc un job **`gate`, sans identité et placé avant `build`** (aucun code du SHA déployé n'est exécuté avant lui), fait un checkout de `${{ github.sha }}` (le commit du workflow, pas « `main` » qui peut avancer entre deux steps) avec `fetch-depth: 0`, et vérifie par `git` en ligne dans `deploy.yml` (`git rev-list --first-parent`, `git merge-base --is-ancestor` ; l'API GitHub n'offre pas de filtre « premier parent ») :
  - le SHA déployé contient `minDeployerSha`, lu dans `scripts/deployProfiles.mjs` **de `main`** (`compare` = `ahead` ou `identical`) ; `minDeployerSha` est relevé à chaque correctif de garde ;
  - le SHA déployé est un **commit de premier parent** de `main` (un état réellement atteint par `main`, pas un commit intermédiaire d'une branche fusionnée) ;
  - le SHA déployé est un ancêtre de `main`.

### 4.5 Phases et recette
- `REQ-3-PHASE-01` — Profil staging : `preflight`, `expand`, `recette`, `contract`, `verify`. Profil prod : `preflight`, `expand`, `contract`, `verify`.
- `REQ-3-PHASE-02` — `preflight` en CI fait aussi, **en lecture seule** : authentification, lecture de l'inventaire Functions, des versions Hosting et de la release Rules, vérification des permissions (IAM-02). Il n'écrit rien, nulle part. Pour la prod, il passe donc par l'environnement `production` et l'approbation d'André. En local, `preflight` ne fait que les contrôles et le build, sans aucun accès distant (comportement actuel).
- `REQ-3-RECETTE-01` — Phase `recette` (staging seulement) : 1) réensemencement relu des fixtures (stock, soldes) ; 2) recette métier vente + échange aller-retour ; 3) reçu écrit dans le document de preuve staging (Firestore), plus dans aucun fichier local. Points de reprise dans Firestore. `contract` lit le reçu dans Firestore.
- `REQ-3-RECETTE-02` — Une recette interrompue laisse un état que la phase `recette` suivante **détecte et répare** avant de recommencer : fonds bloqués, stock réservé, propositions et livraisons en cours. La réparation est **bornée** aux documents portant le marqueur `demoFixture` et aux comptes de recette ; tout autre document en cours bloque la recette au lieu d'être modifié.
  - *Précision L5 (04/12/2026, validée par André le 04/12/2026)* — « réparer » veut dire **mener au bout**, pas défaire. Une proposition `pending` est annulée par son proposant. Une proposition `accepted` est conduite jusqu'au règlement par les callables réels et le coursier de recette, jamais par une écriture Admin sur les fonds ou le stock. Le règlement d'une réparation **n'est pas** soumis au contrôle de conservation, car l'état de départ est inconnu. Ce qui est vérifié : la proposition est `completed` (sinon `RECETTE_REPAIR_NOT_SETTLED`), il ne reste rien en cours, et aucun fonds n'est bloqué ou déduit ni aucun stock réservé avant la nouvelle vente. Une transaction acceptée à des frais de livraison différents des frais relus n'est **jamais** menée au bout : la recette refuse (`RECETTE_FEE_CHANGED`) sans rien capturer, juste après l'acceptation comme à la réparation suivante. Le réensemencement se fait en deux temps. Avant la réparation : coursier actif (l'assignation l'exige), abonnement, complément de `available` des pharmacies (le règlement d'une vente refuse si l'acheteur ne peut pas payer sa part de frais). Après : le stock. Un complément ne s'écrit que si le solde est encore sous le seuil dans la transaction, donc un crédit arrivé entre-temps est conservé. Un lot de recette qui expire dans les 30 jours, ou dont la date est illisible, bloque au lieu d'être réécrit. Le lot vendeur est publié pour la recette, puis retiré de l'échange en fin de recette réussie (son `maxExchangeQuantity` reste tel quel). **Risque résiduel accepté** : pendant la fenêtre où le lot est publié, une pharmacie hors recette peut créer une proposition `pending` dessus ; l'acceptation de la recette l'annule alors (comportement de `acceptExchangeProposal`), ce qui modifie un document hors fixtures. Probabilité faible (quelques secondes, staging). Après une recette ratée, le lot peut rester publié : une proposition étrangère laissée dessus bloque la recette suivante (`RECETTE_FOREIGN_INFLIGHT`) jusqu'à son rejet à la main avec le compte vendeur.
- `REQ-3-RECETTE-03` — Prod : aucune recette mutante. `verify` prod en lecture seule : inventaire Functions == exports attendus, santé, `index.html` distant == build, version Hosting, contenu des Rules actives == `firestore.rules`, et identité du build (L8b) : `build-info.json` servi == `{projet: mediexchange, sha: <SHA déployé>, profil: prod}` **et** `projectId` exposé à l'exécution == `mediexchange`. Pas de recherche de chaîne dans le bundle (la chaîne `mediexchange` figure aussi dans les bundles staging).
- `REQ-3-RECETTE-04` (v3.4) — **Refus avant écriture.** Avant toute écriture sur les données métier, la phase `recette` lit ce qui est en cours autour des comptes de recette. Les données métier sont : soldes, abonnements, profil du coursier, stock, propositions, livraisons, y compris par appel de callable. Cette lecture applique la même classification que la réparation (REQ-3-RECETTE-02), sans rien modifier. Elle refuse à ce stade, sans aucune écriture métier, dans trois cas :
  - une proposition ou une livraison en cours implique un compte hors recette (`RECETTE_FOREIGN_INFLIGHT`) ;
  - une transaction de recette est incohérente (`RECETTE_INCONSISTENT`) ;
  - une transaction acceptée porte des frais de livraison différents des frais relus (`RECETTE_FEE_CHANGED`).

  Avant cette lecture, seules deux écritures restent permises, dans le document de preuve staging : l'effacement du reçu précédent et les points de reprise. L'effacement empêche qu'un ancien reçu survive à une recette ratée. La classification est refaite après le réensemencement des comptes, comme aujourd'hui. **Résiduel** : une transaction étrangère apparue entre les deux lectures (quelques secondes) est encore refusée, mais seulement après les écritures de comptes. **Preuve P15** : une lecture préalable qui trouve une transaction étrangère, une transaction incohérente ou des frais modifiés donne le refus attendu. La séquence d'appels qui précède ne contient alors ni réensemencement, ni appel de callable, ni écriture Admin sur les données métier.
- `REQ-3-DATA-01` (v3.4) — **Contrôle des données avant une phase qui en dépend (procédure).** Avant toute phase qui écrit des données métier, André fait un contrôle de lecture dans la console Firebase, selon la liste du runbook. Cela concerne la `recette` staging, et plus tard le reset et le seed de la prod en étape 4. Le résultat est consigné. Ce contrôle évite un dispatch et une approbation perdus. Ce n'est **pas** une garde : la garde est REQ-3-RECETTE-04, dans le code. Portée :
  - **obligatoire avant les phases de données de la prod (étape 4)**, où aucune garde dans le code n'existe encore ; sa liste exacte s'écrira dans le contrat de l'étape 4 ;
  - **facultatif avant la recette staging, sauf le point 3 (frais de la ville), obligatoire** : REQ-3-RECETTE-04 ne garde que les frais des transactions déjà acceptées ; un frais de ville modifié alors que rien n'est en cours n'est vu qu'après l'acceptation de la vente fraîche, fonds déduits. Liste pour la `recette` (runbook L4, §G) : 1) `exchange_proposals` en `pending` ou `accepted` : aucune n'associe une pharmacie de recette à une pharmacie hors recette ; 2) `deliveries` ni `delivered` ni `cancelled` : aucune ne concerne le coursier ou une pharmacie de recette sans proposition de recette acceptée ; 3) frais de livraison de la ville de recette : achat 20 GHS, échange 24 GHS ; 4) lots de recette : expiration à plus de 30 jours.

### 4.6 Suppressions de fonctions
- `REQ-3-DEL-01` — Dans `expand`, **après** l'instantané de retour arrière et **avant** `deploy --only functions` : calculer `distant \ attendu` ; tout nom hors `allowedDeletions` → refus `UNEXPECTED_REMOTE_FUNCTION` sans aucune mutation ; sinon supprimer un nom à la fois avec `functions:delete <nom> --region <région> --project <id> --force`, relire l'inventaire après chaque suppression. Aucun `--force` sur `deploy`.
- `REQ-3-DEL-02` — Refus `UNSAFE_MIGRATION_REQUIRED` avant toute mutation si l'inventaire distant montre une fonction attendue sous une autre plateforme (gen1/gen2), une autre région ou un autre type de déclencheur.
- `REQ-3-DEL-03` — En étape 3, `allowedDeletions` prod est **vide**. Les index orphelins ne sont jamais supprimés par le circuit.

### 4.7 Garde-fous prod
- `REQ-3-PROD-01` — Avant toute mutation, l'union des fichiers chargés par firebase-tools pour la prod (`.env`, `.env.mediexchange`, `.env.prod`) est validée contre la liste blanche du profil : `SANDBOX_ENABLED` absent, `FUNCTIONS_EMULATOR` interdit, aucune clé inconnue. Même contrôle pour staging (`.env`, `.env.mediexchange-staging`, `.env.staging`).
- `REQ-3-PROD-02` — Builds web prod, **avant toute mutation** : `PHARMAPP_FIREBASE_PROJECT_ID == mediexchange` positivement vérifié ; refus si `SANDBOX_UX=true`, si `USE_EMULATOR=true`, si `USE_STAGING` ou l'ancienne définition `FIREBASE_PROJECT_ID` (projet émulateur, `pharmapp_unified/lib/main.dart:31`, `admin_panel/lib/main.dart:33`) est encore définie, ou si un identifiant staging apparaît dans les dart-defines.
- `REQ-3-PROD-03` — L'instantané de retour arrière est téléversé en artefact de workflow **dans un step dédié avant la première mutation**, sans les archives de sources (elles restent dans le bucket versionné ; seules leurs références sont consignées).

### 4.8 Retour arrière
- `REQ-3-RB-01` — Politique : **retour arrière = commit de revert sur `main` puis cycle complet** staging → prod. Pas de phase `rollback` dans ce lot. L'instantané sert au diagnostic et à une restauration manuelle relue si le cycle complet est impossible.

## 5. Preuves d'acceptation

| # | Preuve | Ce qu'elle doit observer |
|---|---|---|
| P0a | Identité du poste | Après L0 : `gh auth status` = `paulerenee` ; `gh api user` = `paulerenee` ; aucune entrée `crepmaster` dans le gestionnaire d'identification Windows ni dans `gh auth status` ; `git push` d'une branche et création de PR → OK. *Depuis le 19/12 (D13, A11) : `crepmaster` figure dans `gh auth status` comme compte **inactif** ; le contrôle devient `gh api user` = `paulerenee` avant chaque push ou PR.* |
| P0b | Frontière D6/D7/D8 | **Rejouée après L3, contre un vrai run prod en attente.** Si le jeton de travail de `paulerenee` est fine-grained sans droit Actions, les essais ci-dessous se font avec un **jeton d'essai distinct** (fine-grained Actions RW, 1 jour), supprimé aussitôt après, suppression consignée ; si L0 s'est rabattu sur un jeton classique `repo`, c'est ce jeton qui sert. Approbation par l'API avec ce jeton **doté du droit Actions** → refus, avec le **message exact** indiquant que l'utilisateur n'est pas reviewer requis (un 403 de portée ne vaut pas preuve) ; témoin positif : André approuve le même run depuis GitHub Mobile. Dispatch de `deploy.yml` par `paulerenee` → le run démarre mais l'authentification WIF échoue (`actor_id`), refus STS consigné ; côté prod, le job `deploy` ne demande de jeton qu'après approbation : André **approuve délibérément** ce run de phase `preflight`, approbation consignée comme volontaire. **Relance par `paulerenee`** d'un run légitime d'André (« Re-run jobs ») → refus STS (`run_attempt`). PR de `paulerenee` touchant `scripts/` → fusion bloquée tant qu'André n'a pas approuvé. |
| P0c | Limites de claude.ai/code (D11) | Depuis une session claude.ai/code sur `pharmapp`, après L3 : (a) tentative d'approuver un run staging en attente d'environnement → refus attendu, message exact consigné ; **si l'approbation réussit, l'étape 3 s'arrête** et D11 revient à André ; (b) dispatch de `deploy.yml` par la session → le run attend l'approbation staging, André le **rejette** depuis Mobile, rejet consigné. Ces essais sont lancés à la demande d'André, qui les observe. |
| P1 | Tests du déployeur | Chaque refus vérifie : le code de refus, **la séquence d'appels qui l'a précédé** (preuve que les gardes antérieures ont été franchies) et **l'absence de tout appel mutant** — `deploy`, `functions:delete` côté CLI **et** `set`/`update` côté Admin Firestore. Cas : profil inconnu, hors CI, promotion (SHA différent, empreinte différente, phase staging manquante, ordre incorrect, dernière tentative en échec, `expand` échoué postérieur, SHA non ancêtre de `main`, artefact expiré, run staging vert lancé ou relancé par un autre acteur qu'André, SHA hors format, SHA sous `minDeployerSha`, SHA hors premier parent de `main`), `UNEXPECTED_REMOTE_FUNCTION`, `UNSAFE_MIGRATION_REQUIRED`, `.env` hors liste blanche, `FUNCTIONS_EMULATOR`, `SANDBOX_UX` en prod. Les réponses de l'API GitHub utilisées par les tests sont des **fixtures capturées sur de vrais runs** de la répétition (P2), jamais inventées. |
| P2 | Répétition staging | Cinq exécutions GitHub Actions vertes `preflight`, `expand`, `recette`, `contract`, `verify` ; liens consignés. L'empreinte Functions est identique dans les cinq (reproductibilité inter-runner). |
| P3 | Reprise de recette | Une recette volontairement interrompue, puis une phase `recette` qui répare et réussit. |
| P4 | Prod en lecture | Exécution `preflight` prod : WIF prod OK, inventaire lu, permissions vérifiées. **Instantané prod avant/après** : révisions et `updateTime` des fonctions, versions Hosting, release Rules, liste des index, existence et `updateTime` des documents `deployment_proofs` → identiques. **Chaque lecture doit réussir** : une lecture refusée ou en erreur fait échouer la preuve (jamais traitée comme « absent »). |
| P5 | Refus GitHub | Exécution depuis une autre branche → refusée par la politique d'environnement. |
| P6 | Refus WIF, clause par clause | **Un essai par clause**, toutes les autres satisfaites, chacun avec refus STS consigné : mauvais `workflow_ref` (second fichier de workflow sur `main`, ajouté puis retiré par André), mauvais `ref` (**sur fournisseur jetable seulement** : la politique d'environnement refuse une autre branche avant toute demande de jeton, cf. P5), mauvais `environment`, mauvais acteur (dispatch par `paulerenee`, cf. P0b ; ou dispatch par `GITHUB_TOKEN` depuis un workflow d'essai poussé puis retiré par André), relance (`run_attempt` ≠ 1, cf. P0b), événement autre que `workflow_dispatch`. Plus un **témoin positif** (le run légitime s'authentifie). Si un cas ne peut être reproduit sans affaiblir une autre protection, il est testé sur un fournisseur WIF jetable portant la même expression CEL, et la limite est écrite. |
| P7 | Clés | `gcloud iam service-accounts keys list --managed-by=user` vide pour les deux comptes. |
| P8 | Environnements | Sorties de l'API environnements (`production` : reviewer André, branche `main`), avec les valeurs de `prevent_self_review` (attendu `false` : André dispatche puis approuve lui-même) et `can_admins_bypass` consignées telles quelles. |
| P9 | Surface | `deploySurface.test.mjs` vert, y compris un test planté par motif interdit dans `.github/workflows/` qui doit échouer. |
| P10 | Sandbox | Pour **chacun des quatre sites exportés** de §2.3-13 : (a) `FUNCTIONS_EMULATOR=true` seul sur projet `mediexchange` → comportement sandbox refusé ; (b) `SANDBOX_ENABLED=true` seul sur `mediexchange` → refus **par le site lui-même**, pas seulement par l'assertion au chargement d'autres modules ; (c) `SANDBOX_ENABLED=true` + `FUNCTIONS_EMULATOR=true` sur `mediexchange` → refus ; (d) témoin positif : `SANDBOX_ENABLED=true` sur `mediexchange-staging` → autorisé. Chaque test Jest appelle l'export réel, pas seulement `sandboxGate`. (e) Émulateur `demo-pharmapp` : `SANDBOX_ENABLED=true` fourni par un `.env.local` non suivi, exercé **par la CLI de l'émulateur** (appel réel d'un export sandbox), pas par Jest qui positionnerait l'environnement lui-même. `devCredit`/`devSubscription` (non exportés) : supprimés dans L7 ; à défaut, un test au niveau du module prouve qu'ils ne sont pas exportés. |
| P12 | Liste blanche `.env` | Commit d'essai ajoutant une clé hors liste à un `.env` suivi → refus par `ci.yml` sur la branche, **seul contrôle opposable** (le pre-commit se contourne par `--no-verify` ou `core.hooksPath`, §2.4-21 : il est un confort, son refus est consigné mais ne vaut pas preuve). Exécuté dans un clone propre. |
| P13 | Identité du build | `build-info.json` servi par staging après P2 == `{projet: mediexchange-staging, sha, profil: staging}` **et** `projectId` exposé à l'exécution par l'app staging == `mediexchange-staging` (L8b). Cas négatif : build sans `PHARMAPP_FIREBASE_PROJECT_ID` → refus au build ou au démarrage, jamais de repli sur `demo-pharmapp`. |
| P11 | Revue | Revue d'architecte (agent Claude) du code ; constats traités par écrit. |
| P14 | Build en CI (REQ-3-CI-01) | Le job `deploy-build` est vert sur la PR qui l'introduit, et le test de parité détecte chaque divergence introduite exprès (mutations). |
| P15 | Refus avant écriture (REQ-3-RECETTE-04) | Une lecture préalable qui trouve une transaction étrangère, une transaction incohérente ou des frais modifiés donne le refus attendu. La séquence d'appels qui précède ne contient alors ni réensemencement, ni appel de callable, ni écriture Admin sur les données métier. |
| P16 | `CODEOWNERS` effectif (D8, D9, D15) | (1) Après le push de la branche, `GET /repos/crepmaster/pharmapp/codeowners/errors?ref=<branche>` renvoie exactement `{"errors":[]}` (lecture par `paulerenee` ; un 404 ou toute autre réponse n'est pas une réussite). (2) Après le réglage de l'annexe B étape 8, André constate dans la règle de protection de `main`, par capture d'écran ou par `GET …/branches/main/protection` lancé par lui-même : « Require a pull request before merging », « Require review from Code Owners » et « Dismiss stale pull request approvals » cochés, et il consigne la valeur de « Require approvals » (nombre requis) et de « Require approval of the most recent reviewable push ». (3) Avec « Require approvals » à 0, la première PR de `paulerenee` après le réglage : checks verts, `crepmaster` demandé comme relecteur, `reviewDecision` = `REVIEW_REQUIRED` et fusion bloquée tant qu'André n'a pas approuvé ; le nombre requis étant 0, ce blocage ne peut venir que de `CODEOWNERS`. (4) Une PR qui ne touche que `docs/` donne le même résultat (D15 : aucune exception). Si (3) échoue, résiduel A4 (a) : « Require approvals » passe à 1. |

## 6. Prérequis posés pour l'étape 4

1. Inventaire prod en lecture seule : nom, région, plateforme, runtime, déclencheur de chaque fonction ; cela fixe `allowedDeletions` et les cas `UNSAFE_MIGRATION_REQUIRED`.
2. Mutations de configuration prod à lister : versionnement du bucket des sources (exigé par `deployRemoteProof.mjs:137-141`), APIs, Artifact Registry, applications web enregistrées, Identity Platform + Email/Password, `run.invoker allUsers` sur les callables, cibles Hosting, compte d'exécution dédié si nécessaire, éventuels journaux Data Access Firestore.
3. Définition du reset : collections, utilisateurs Auth (les 3 admins désactivés le 03/12), Storage, instantané préalable, ordre reset / Rules / seed `system_config` GH/Accra ; sort des audits marqués BLOQUANT (TD-MSISDN-AUDIT, TD-LICENSE-REGISTRATION-AUDIT).
4. Emplacement du document de preuve prod : le compte de déploiement ne doit pas pouvoir lire les wallets et le ledger à l'approche de l'argent réel (base Firestore nommée dédiée avec condition IAM, à vérifier, ou autre support).
5. Fenêtre d'ancien client : prod sans utilisateurs avant le pilote → interruption acceptée au premier déploiement ; à rediscuter avant tout déploiement post-lancement.

## 7. Doutes de l'auteur (v3)

- **A1** — Tranché au round 2 : le job `deploy` exécute de toute façon du code de dépendances (découverte des fonctions) ; le hook est conservé, le résiduel est écrit en GHA-05.
- **A2** — `REQ-3-IAM-02` « déduit de la source » : je ne suis pas certain de pouvoir établir la liste complète par lecture ; la répétition staging reste la vérification, avec le risque qu'un chemin propre au premier déploiement prod manque.
- **A3** — Support WIF de firebase-tools 15.24.0 : probable d'après la revue (google-auth-library avec `externalclient`), non prouvé ; P4 le prouve. Pas d'alternative par jeton d'accès brut (non documentée dans cette CLI).
- **A4** — Fermé par D6/D8 : les agents travaillent sous `paulerenee`, André peut donc approuver leurs PR, et `CODEOWNERS` rend son approbation obligatoire sur les chemins sensibles. Résiduels : (a) si GitHub n'accepte pas Code Owners avec 0 approbation globale, toute PR exigera André (charge à constater) ; (b) une PR **d'André lui-même** sur un chemin sensible ne peut pas être approuvée par lui (`enforce_admins: true`) : André ne modifie pas ces chemins, ou désactive temporairement la règle, ce qui est tracé par GitHub. Procédure de désactivation temporaire, à suivre à la lettre : (1) noter l'heure et la PR concernée ; (2) décocher « Require review from Code Owners » ; (3) fusionner cette seule PR ; (4) recocher immédiatement ; (5) vérifier par `GET /repos/crepmaster/pharmapp/branches/main/protection` que la règle est revenue, sortie consignée dans la PR. **Constat du 20/12** : aucun `.github/CODEOWNERS` n'existait dans l'historique, et les PR #17 à #19 ont été fusionnées sans revue ; A4 n'était donc pas fermé avant le lot qui ajoute ce fichier. Il est fermé quand P16 est observée. Depuis D15, le repli de (a) (« Require approvals » à 1) ne change plus la charge d'André, qui approuve déjà toute PR. Pour éviter (b) sur les fichiers que D13 fait pousser par André : la branche est poussée par André, mais la PR est **ouverte par `paulerenee`**, et André l'approuve en propriétaire de code.
- **A5** — Fermé par D6 et IAM-04 : `paulerenee` n'a pas la portée `workflow` et ne peut donc pas modifier `.github/workflows/` ; un dispatch par `paulerenee` ou par `GITHUB_TOKEN` échoue à la condition `actor_id`. La présence et la valeur exactes de `actor`/`actor_id` dans le jeton OIDC GitHub restent **à vérifier sur la documentation officielle**, puis par P0b/P6.
- **A6** — Atténué : l'empreinte vient d'un artefact staging (et non d'un résumé), elle est recalculée par le run prod, et le zip distant est contrôlé après déploiement. Un job staging compromis suppose du code compromis sur `main`, que D8 fait relire par André.
- **A7** — Je ne suis pas certain qu'un jeton fine-grained de `paulerenee` puisse viser un dépôt dont il n'est que collaborateur ; le repli est un jeton classique `repo` (L0). Avec `repo`, ce compte peut aussi agir sur ses deux dépôts personnels : sans enjeu.
- **A8** — `SANDBOX_UX` : les chemins UX prod (preuve de livraison…) ne sont jamais exercés par la recette staging. Couverts par des tests de widgets seulement ; un essai manuel en prod sera nécessaire à l'étape 4.

- **A9** — D11 (et le maintien du connecteur Codex, §2.4-21d) affaiblit D8/D9 : une session claude.ai/code reliée à `crepmaster` peut, en principe, approuver une PR au nom d'André, et `CODEOWNERS` ne distingue pas cette approbation d'une approbation humaine. Le contrôle humain du code repose alors sur une **règle de conduite**, pas sur une barrière technique : André ne demande jamais à une session cloud de relire, approuver ou fusionner une PR, et approuve lui-même depuis GitHub Mobile. Je ne suis pas certain que GitHub signale visiblement une approbation faite par une application au nom d'un utilisateur ; à constater lors de P0c. L'approbation exigée sur `staging` (GHA-06) borne le risque côté déploiement. La recommandation A (ajouter `paulerenee` comme collaborateur des autres dépôts et relier claude.ai à `paulerenee`) reste la sortie si ce résiduel devient inacceptable, notamment avant l'argent réel (étape 6).

- **A10** — D10 non retenu : `crepmaster` reste connecté à github.com dans le profil Chrome où l'extension Claude in Chrome peut agir. Un agent qui piloterait ce navigateur disposerait des droits d'administrateur d'André : modifier la protection de `main`, les environnements (y compris retirer l'approbateur requis), les secrets, approuver une PR ou un déploiement en attente. Seule la **consigne** interdit aux agents d'agir sur github.com (D7, écrite dans ce contrat, que D15 place sous `CODEOWNERS` ; à reporter dans `CLAUDE.md` et dans `AGENTS.md`, à créer) ; aucune barrière technique. Conséquence : WIF reste la seule barrière technique côté GCP, et un changement de la condition WIF exige une identité GCP qu'aucun agent ne détient. À réévaluer avant l'étape 6 (argent réel).

- **A11** — D13, constat du 19/12/2026. Le fichier `%APPDATA%\GitHub CLI\hosts.yml` du poste a été modifié le **15/12/2026 à 07:35** : `gh` y est connecté à `crepmaster`, compte actif, portée `workflow` comprise. **Origine non établie** (la session de l'agent était inactive du 08 au 18/12). Conséquence constatée : les PR **#13** (fusionnée, `6ab02a5c`) et **#14** ont été poussées et ouvertes sous `crepmaster` par l'agent, qui n'avait pas vérifié l'identité (les commits portent l'auteur `paulerenee`, les PR #11 et #12 du 08/12 l'auteur `paulerenee`). Le 19/12, `gh auth switch` a remis `paulerenee` comme compte actif (vérifié : `gh api user` = `paulerenee`, portées `read:org`, `repo`). Ce que le jeton conservé permettrait encore par l'API, sans navigateur : modifier `.github/workflows/` (rouvre A5) ; lancer `deploy.yml` avec `crepmaster` pour acteur, ce qui **satisfait la condition WIF `actor_id`** ; **approuver un déploiement en attente**, staging ou prod, André étant l'approbateur requis (contourne D7) ; ouvrir des PR au nom d'André, que `CODEOWNERS` ne peut plus soumettre à son approbation (A4 b). Seule la règle de conduite de D13 l'empêche ; aucune barrière technique. P0a n'est plus satisfait tel qu'écrit (`crepmaster` apparaît dans `gh auth status`). Sortie : `gh auth logout -h github.com -u crepmaster` sur le poste, puis révocation de l'application OAuth « GitHub CLI » dans les réglages GitHub d'André. À réévaluer avec A9 et A10 avant l'étape 6 (argent réel).

## 8. Ordre d'exécution (après gel)

1. L0 par André (compte `paulerenee`, jeton, révocations ; `CODEOWNERS` et protection de `main` après la PR qui ajoute `CODEOWNERS`), P0a.
2. L1, L2, L6, L7, L8, L8b, L9 + P1 (sans les cas d'API GitHub), P9, P10, P12 (code local, aucune ressource distante), revue d'architecte du lot.
3. L4 staging (André, Cloud Shell/Console), environnements GitHub, P8.
4. L3 : `deploy.yml` est **poussé par André** (ni `paulerenee` ni le poste n'ont la portée `workflow`). *Amendement du 06/12/2026, accord d'André :* la condition B1 n'acceptant que `deploy.yml@refs/heads/main`, le lot (contrat + L1-L9) est **fusionné dans `main` avant P2**, puis `MIN_DEPLOYER_SHA` est posé sur `main` ; la prod reste fermée (`PROMOTION_CHECK_NOT_IMPLEMENTED`, aucun accès WIF prod). L'étape 6 devient une seconde PR. Puis L5, P2, P3, P5, P6 (côté staging), P13 ; capture des fixtures d'API et fin de P1.
5. L4 prod (§3.3 seulement), P4, P6 (côté prod), P7, P0b.
6. Revue d'architecte finale ; mise à jour ADR-002, `STAGING_WORKFLOW.md`, CLAUDE.md, `AGENTS.md` ; seconde PR vers `main` (la première a porté le lot avant P2, voir point 4).

## Annexe A — Traitement des revues

### Revue v1

| Constat | Traitement v2 |
|---|---|
| B1 suppressions après expand | REQ-3-DEL-01 : suppressions dans `expand`, avant le déploiement Functions |
| B2 `.env` dans l'empreinte | L6 + PROMO-01 : `.env` versionnés, sans secret, paquet identique |
| B3 jeton GitHub de l'agent | D6, L0, P0 ; résiduel en A4/A5 |
| M1 condition WIF large | IAM-04 |
| M2 jeton OIDC exposé | GHA-03/04 : job `build` sans identité, `--ignore-scripts`, env en liste blanche |
| M3 modèle contradictoire | L3 : une exécution = une phase ; PHASE-01 |
| M4 recette sans reprise | RECETTE-01/02, P3 |
| M5 IAM-02 vs PROMO-02 | IAM-06 : la prod ne lit plus rien dans GCP staging ; promotion via API GitHub |
| M6 preuve forgeable | PROMO-02/03 ; résiduel A6 |
| M7 pointe de `main` | PROMO-06 |
| M8 P4 vide | PHASE-02 + P4 par instantané avant/après |
| M9 P5 n'exerce pas WIF | P6 séparé |
| M10 espion et testabilité | L1 orchestration injectable ; P1 réécrit |
| M11 retour arrière | RB-01, PROD-03 |
| M12 init web prod non exercée | L8, PROMO-05, RECETTE-03 |
| M13 privilège réel | IAM-02/03, §6.4 |
| M14 plan GitHub | Dépôt public : environnements disponibles ; P8 le prouve |
| m1 `.env.prod`, `FUNCTIONS_EMULATOR` | PROD-01, L7 |
| m2 fichier d'identifiants | GHA-09 |
| m3 concurrency | GHA-07 |
| m4 cache, Flutter | GHA-01 |
| m5 contrainte d'organisation | IAM-05 |
| m6 `redactSecrets` | GHA-08 |
| m7 surface | L9, P9 |
| m8 migrations sautées | DEL-02 |
| m9 index orphelins | DEL-03 |
| §1 omissions de l'état constaté | §2.1-2 complété |

### Revue v2 (round 2)

| Constat | Traitement v3 |
|---|---|
| N1 approbation via la session navigateur | D7 (GitHub Mobile seulement, agents interdits sur github.com), §2.4-20, P0b |
| N2 mitigation A4 circulaire | D6 (`paulerenee`), D8 + `CODEOWNERS` (L0) ; PROMO-03 : le résumé n'est plus le contrôle ; comparaison ouverte par André |
| N3 code de dépendances dans `deploy` | GHA-05 : résiduel écrit et borné ; hook conservé |
| N4 artefact non lié à git | GHA-04 : checkout du SHA, seuls `lib/` et `build/web/` viennent de l'artefact |
| N5 variables web inaccessibles à `build` | GHA-03 : variables de dépôt ou profil versionné, arbitrage André |
| N6 six sites `FUNCTIONS_EMULATOR` | §2.3-13, L7, P10 (chaque export réel) |
| N7 PROMO-06 trompeur | PROMO-06 : entrée `sha`, ancêtre de `main` vérifié par l'API |
| N8 secret dans un `.env` suivi | L6 : liste blanche en CI et pre-commit, P12 ; secret scanning et push protection déjà actifs |
| (c) promotion via API GitHub | PROMO-02 : `run-name`, API Deployments, dernière tentative, `run_started_at`, artefact d'empreinte ; PROMO-04 sur le dernier `expand` lancé |
| (d) `actor_id` | IAM-04 ; vérification documentaire due, P0b/P6 |
| (e) L8 insuffisant | L8 : `FIREBASE_*` séparé de `SANDBOX_UX`, 15 usages inventoriés ; L8b ; A8 |
| N9 poussée des workflows | §8 étape 4 : André pousse `deploy.yml` |
| N10 `preflight` distant | PHASE-02 : CI distant via environnement, local sans distant |
| N11 concurrence et approbation | GHA-07 : groupe sur le job `deploy`, PROMO après approbation |
| N12 P6 multi-clauses | P6 clause par clause + témoin positif |
| N13 P4 lectures en échec | P4 : chaque lecture doit réussir |
| N14 fixtures inventées | P1 : fixtures capturées sur de vrais runs |
| N15 `testIamPermissions` | IAM-02 : limite écrite |
| Recette : droits du compte staging | IAM-02 |
| M4 réparation bornée | RECETTE-02 : marqueur `demoFixture`, propositions et livraisons couvertes |
| B1 `--region` | DEL-01 |
| RECETTE-03 recherche de chaîne | RECETTE-03 + L8b `build-info.json`, P13 |
| §2 contredit | l.178-179 corrigé ; §2.2-9 « non vérifié » ; §2.3-13 et -15 complétés ; A1 corrigé |

### Revue v3 (round 3)

Verdict : « gelable après corrections », pas de changement de structure.

| Constat | Traitement v3.1 |
|---|---|
| V3-1 relance d'un run d'André par `paulerenee` | IAM-04 : `assertion.run_attempt == '1'` ; P0b et P6 : cas de relance → refus STS ; résiduels du rôle Write en L0 (annuler un run prod en plein `expand` → retour par RB-01) |
| V3-2 session `crepmaster` dans le Chrome du poste | D10 non retenu par André : session conservée, résiduel A10 ; approbations par Mobile seulement (D7) |
| V3-3 historique des runs supprimable | PROMO-02 : Deployments filtrés sur `github-actions[bot]` ; PROMO-04 recoupé avec `build-info.json` et la version des Functions staging, publics |
| V3-4 `CODEOWNERS` incomplet | L0 : `* @crepmaster`, sauf `/docs/` et Markdown autre que `CLAUDE.md`/`AGENTS.md` ; D9 acté |
| V3-5 SHA ancien = script ancien | PROMO-07 : `minDeployerSha` lu sur `main`, premier parent de `main`, contrôles exécutés avec le code de `main` avant le checkout du SHA |
| V3-6 clause acteur inatteignable en P0b/P6 | P0b : jeton d'essai distinct, supprimé après ; P6 : variante `GITHUB_TOKEN` par workflow d'essai d'André |
| V3-7 `build-info.json` n'atteste pas l'app | L8 : `PHARMAPP_FIREBASE_*` sans défaut ; L8b : `projectId` réellement utilisé exposé et comparé ; RECETTE-03, P13 |
| V3-8 P10 « six sites » faux | L7 : `devCredit`/`devSubscription` supprimés ; P10 sur quatre exports, cas émulateur avec `SANDBOX_ENABLED` par `.env.local` |
| V3-9 `build/web/` non lié à git | GHA-05 : second résiduel écrit et borné |
| V3-10 pre-commit contournable | P12 : seul `ci.yml` fait preuve, clone propre |
| V3-11 `courier_journey_controls.dart:15` omis | §2.3-15 complété, piège du défaut `demo-pharmapp` noté |
| V3-12 clause `ref` non testable directement | P6 : sur fournisseur jetable seulement |
| V3-13 réglages d'environnement implicites | GHA-06 et P8 : `prevent_self_review` et `can_admins_bypass` consignés |
| V3-14 désactivation temporaire non encadrée | A4 : procédure en cinq points, vérification par l'API |

### Revue v3.1 (round 4, vérification ciblée)

Verdict : « gelable après corrections ». Constats vérifiés contre le dépôt avant traitement (`health` renvoie `ok` ; `AGENTS.md` non suivi ; `.claude/**/*.md` et `pharmapp_unified/CLAUDE.md` suivis ; L6 et PROD-02 tels que cités).

| Constat | Traitement v3.2 |
|---|---|
| M1 exception Markdown de `CODEOWNERS` | L0 et annexe B : seule exception `/docs/**`, `.claude/` et `**/CLAUDE.md` réaffirmés ; résiduel `/docs/` écrit |
| M2 Deployments n'attestent pas le SHA, filtre `creator` vide | PROMO-02 : filtre `actor.id`/`triggering_actor.id` = André ; Deployments réduits au lien environnement ↔ run |
| M3 injection par l'entrée `sha` | GHA-10 : `choice`, regex 40 hex, passage par `env:`, contrôle statique P9 ; cas ajoutés à P1 |
| M4 endpoint de version Functions inexistant | PROMO-04 : recoupement limité à Hosting, résiduel écrit |
| M5 PROD-02 sur l'ancienne définition | PROD-02 : `PHARMAPP_FIREBASE_PROJECT_ID`, refus de `USE_EMULATOR` et de `FIREBASE_PROJECT_ID` |
| M6 P0b refus par portée du jeton | P0b : essai avec un jeton doté du droit Actions, message exact exigé |
| M7 L6 « avant publication » faux | L6 : seule la push protection précède la publication ; rotation obligatoire écrite |
| M8 méthode L8b ouverte | L8b : navigateur sans interface fixé, job séparé sans `id-token` |
| m1 premier parent | PROMO-07 : job `gate` sans identité avant `build`, `github.sha`, `fetch-depth: 0`, `git` en ligne |
| m2 relance et sélection | PROMO-02 : dernier run lancé par André par phase ; « ne jamais relancer » |
| m3 `deployments: read` | GHA-02 |
| m4 concurrence non vérifiée | GHA-07 : à prouver en P2 ; un seul dispatch à la fois d'ici là |
| m5 P10 | P10 : cas `SANDBOX_ENABLED` seul ; émulateur exercé par la CLI ; §2.3-13 corrigé |
| m6 `AGENTS.md` non suivi | §2.4-21b corrigé |
| m7 D9/D10 en attente | D9 oui ; D10 non (A10) |
| m8 P0b côté prod | P0b : approbation délibérée d'un `preflight` lancé par `paulerenee` |
| m9 numéros de ligne `sandboxGate.ts` | sans conséquence, non modifié |

## Annexe B — Procédure L0 (pour André)

1. Compte `paulerenee` : double authentification activée (fait le 03/12), aucune organisation, rien d'autre de sensible.
2. Avec `crepmaster` : dépôt `pharmapp` → Settings → Collaborators → Add people → `paulerenee`, rôle **Write**. Avec `paulerenee` : accepter l'invitation.
3. Avec `paulerenee`, créer le jeton : d'abord **Fine-grained** (Resource owner `crepmaster`, dépôt `pharmapp`, Contents RW, Pull requests RW) si GitHub le propose ; sinon **classique**, portée **`repo` seule**, 30 jours.
4. Sur le poste : `gh auth logout`, `gh auth login --with-token` (jeton de `paulerenee`), `gh auth setup-git`.
5. Avec `crepmaster` : supprimer le jeton fine-grained du 03/12 ; Settings → Applications → **Authorized OAuth Apps** : révoquer « GitHub CLI » et « Git Credential Manager » ; onglet **Installed GitHub Apps** : vérifier les applications ayant accès à `pharmapp` (connecteur Codex compris) ; aucune ne doit avoir Actions, Deployments ou Workflows en écriture.
6. Gestionnaire d'identification Windows : supprimer les entrées `git:https://github.com`.
7. Navigateur : *étape non retenue* (D10 non). `crepmaster` reste connecté dans le profil Chrome de l'extension ; résiduel A10.
8. Après la PR qui ajoute `.github/CODEOWNERS` (contenu : `* @crepmaster`, sans aucune exception, D15 ; branche poussée par André, règle D13 sur `.github/`, la portée `workflow` ne bloquant techniquement que `.github/workflows/` ; PR ouverte par `paulerenee`, A4) : avec `crepmaster`, protection de `main` → « Require review from Code Owners », « Dismiss stale pull request approvals » ; puis P16.
9. Installer GitHub Mobile, connecté à `crepmaster`, notifications de déploiement activées.
10. Vérification P0a par Claude depuis le poste.
