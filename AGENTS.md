# AGENTS.md

Consignes pour tout agent de code qui travaille sur ce dépôt (Codex, Claude Code ou
autre). Créé le 2026-12-20 par la PR de documentation prévue au contrat de l'étape 3
(A10).

**Ce fichier ne remplace rien.** La source de vérité sur le projet est
[CLAUDE.md](CLAUDE.md) ; les règles ci-dessous y sont détaillées (« RÈGLE A ») et
viennent du contrat figé
[docs/release/CONTRACT_STEP3_DEPLOY_GHA.md](docs/release/CONTRACT_STEP3_DEPLOY_GHA.md)
(décisions D6, D7, D11/A9, D13, D15). En cas de divergence, le contrat fait foi, puis
`CLAUDE.md`. Lire `CLAUDE.md` avant toute tâche.

## Règles non négociables

1. **Compte GitHub : `paulerenee`.** Avant chaque `git push` et chaque création de PR,
   vérifier que `gh api user --jq .login` rend `paulerenee`. Sinon, s'arrêter et
   prévenir André.
2. **Le jeton `crepmaster` présent dans `gh` n'est jamais utilisé** : ni push, ni PR,
   ni lancement, relance, annulation ou approbation de run, ni approbation ou fusion de
   PR. Ne jamais basculer `gh` vers ce compte.
3. **Aucune action sur github.com par un navigateur** (extension, contrôle d'écran).
   Les réglages GitHub sont faits par André seul.
4. **Les fichiers `.github/` sont poussés par André**, depuis Cloud Shell, jamais par
   un agent.
5. **PR** : ouvertes par `paulerenee`, en état prêt (pas en brouillon). `CODEOWNERS`
   attribue tout le dépôt à André : chaque PR, documentation comprise, attend son
   approbation. André fusionne ; aucun agent ne fusionne ni n'approuve.
6. **Aucun déploiement direct.** Seul `preflight` s'exécute en local ; les phases
   distantes passent par le workflow `deploy.yml`, lancé et approuvé uniquement par
   André. Jamais de « Re-run », jamais de suppression de run.
7. **Avant chaque push, documentation comprise** : `npm run test:deploy` à la racine,
   sortie montrée. Ce test lit aussi les documents.
8. **Secrets** : ne jamais demander de code, de mot de passe ou de jeton ; ne jamais
   reproduire la valeur d'une variable ou d'un secret GitHub du dépôt.
