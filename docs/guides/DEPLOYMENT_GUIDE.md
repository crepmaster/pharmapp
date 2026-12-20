# PharmApp — Statut de déploiement

> **Page de statut sécurisé.** Ce document ne contient **aucune procédure de
> déploiement copiable**. L'ancien guide pas-à-pas (réinstallation globale de la
> CLI, sélection de projet, déploiements directs vers la production) a
> été retiré le 2026-07-22 par
> [ADR-002](../adr/ADR-002-consolidated-deployment-surface.md) — son historique
> reste consultable dans l'historique Git de ce fichier.

## Règle

```text
Le déploiement direct est interdit. Seule la phase preflight s'exécute en local :
npm run deploy -- preflight --project=mediexchange-staging

Les phases distantes (expand, recette, contract, verify) ne tournent que dans
le workflow GitHub Actions deploy.yml de main, lancé et approuvé par André.
Aucune commande de déploiement Firebase ou GCloud ne doit être exécutée directement.
```

## Ce qui est disponible aujourd'hui

- **`preflight`** — ne mute rien : elle installe
  depuis les lockfiles, build, vérifie les exports, exécute les tests backend,
  la barrière, les tests Firestore Rules (CLI locale verrouillée), calcule
  l'empreinte de l'artefact Functions et refuse toute dérive Git. Elle prouve
  qu'un commit est déployable, sans le déployer.

## Phases staging supplémentaires

- **`expand`** — construit et vérifie Functions et les deux sites Web, puis
  publie indexes, Functions et Hosting dans cet ordre. Il inscrit une preuve
  distante après vérification de l'inventaire, de health et des deux pages.
- **`contract`** — déploie les Rules seulement si cette preuve correspond au
  commit et à l'empreinte Functions reconstruite localement.
- **`verify`** — relit la preuve et contrôle les surfaces distantes.

La phase `recette` (vente puis échange aller-retour avec les comptes de
recette) s'intercale entre `expand` et `contract`. Ces phases ont été
exécutées sur staging (dernier cycle complet le 2026-12-20). Le chemin
production reste fermé jusqu'à l'étape 4. Voir le workflow staging pour le
mode opératoire.

## Où trouver le reste

- **Workflow staging** (source de vérité du process) :
  [../release/STAGING_WORKFLOW.md](../release/STAGING_WORKFLOW.md).
- **Setup projet staging** :
  [../release/STAGING_SETUP_FIREBASE_PROJECT.md](../release/STAGING_SETUP_FIREBASE_PROJECT.md).
- **Décisions d'architecture de livraison** :
  [../adr/ADR-002-consolidated-deployment-surface.md](../adr/ADR-002-consolidated-deployment-surface.md).
