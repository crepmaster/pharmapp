# Active Documentation Index

This file lists operational, up-to-date documentation. For deprecated or historical docs, see **[`docs/archive/`](archive/)**.

> Policy: only documents listed here (and [`../CLAUDE.md`](../CLAUDE.md)) are considered source of truth for current engineering. Anything in `docs/archive/` is preserved for traceability but **must not pilot ongoing work**.
>
> **Listed-active rule** : a document listed below must not contain stale `PRODUCTION READY` claims, must not reference functions/features that no longer exist in the codebase, and must not reference deleted directories (`pharmacy_app/`, `courier_app/`) as active modification targets. If a listed doc drifts into any of these states, it must be moved to `docs/archive/` and removed from this index.

---

## 🎯 Top-level source of truth

- **[../CLAUDE.md](../CLAUDE.md)** — Canonical state of the project, locked product decisions, sprint backlog, dev commands, architecture, testing procedures. **This is the ONLY top-level source of truth.**

## 🗄️ Historical pointers (NOT source of truth)

- **[../CLAUDE-ARCHIVE.md](../CLAUDE-ARCHIVE.md)** — Read-only snapshot of the pre-cleanup `CLAUDE.md`. Contains stale claims explicitly disclaimed in its header. Consult for git-history context only.

---

## 📋 Documentation index (`docs/`)

### Operational meta-docs (top-level)

- [README.md](README.md) — Doc-hygiene policy and index pointer.
- [ACTIVE_DOCS.md](ACTIVE_DOCS.md) — This file. Lists active docs.
- [DEVELOPMENT_COMMANDS.md](DEVELOPMENT_COMMANDS.md) — Stub. Redirects to `CLAUDE.md`.
- [FILE_STRUCTURE_ACTIVE_VS_OBSOLETE.md](FILE_STRUCTURE_ACTIVE_VS_OBSOLETE.md) — Stub. Historical pointer to `CLAUDE.md`.
- [AGENTS_SYSTEM_README.md](AGENTS_SYSTEM_README.md) — Agents system overview.

### Architectural Decision Records (`docs/adr/`)

- [adr/ADR-001-topup-architecture-multi-country.md](adr/ADR-001-topup-architecture-multi-country.md) — Multi-country top-up + canonical `amountMinor` decision.
- [adr/audits/ADR-001-monetary-audit.md](adr/audits/ADR-001-monetary-audit.md) — Companion monetary audit.

### Active specs (`docs/specs/`)

- [specs/CONTRACT_ADMIN_MASTER_DATA_AND_TREASURY_V1.md](specs/CONTRACT_ADMIN_MASTER_DATA_AND_TREASURY_V1.md) — Admin master data & treasury contract V1 (closed, kept for reference of the contract scope).

### Feature contracts (top-level `docs/`)

- [f-bloc2-p2-medicine_requests_exchange.md](f-bloc2-p2-medicine_requests_exchange.md) — F-BLOC2-P2 Sprint 4 contract (Medicine Requests Exchange Mode, Firestore shapes, flows, 9 verrous architecte, test coverage map).

### Release plans (`docs/release/`)

- [release/SPRINT_5_E2E_CLOSURE_PLAN.md](release/SPRINT_5_E2E_CLOSURE_PLAN.md) — Sprint 5 E2E recipe (8 scénarios, flow A `createExchangeProposal` vs flow B `medicine_request` explicitement nommés, pre-requis staging, commandes, critères PASS/CONDITIONAL PASS/BLOCKED).
- [release/STAGING_SETUP_EMULATOR.md](release/STAGING_SETUP_EMULATOR.md) — Phase 1 stratégie hybride (Firebase Emulator Suite local, gratuit, ~30 min setup). Couvre 8/8 scénarios logique mais **insuffisant** comme preuve PASS.
- [release/STAGING_SETUP_FIREBASE_PROJECT.md](release/STAGING_SETUP_FIREBASE_PROJECT.md) — Phase 2 stratégie hybride (vrai projet `mediexchange-staging`, ~2h setup, billing Spark/Blaze selon besoin webhooks). **Seule phase qui transite Sprint 5 en PASS** (architect lock 2026-05-14).
- [release/SPRINT_5_MONITORING_7D.md](release/SPRINT_5_MONITORING_7D.md) — Sprint 5 post-deploy 7j runbook (7 checks Cloud Logging + Firestore, cadence J+0/1/3/7, seuils d'alerte, escalation P0..P3). Runbook manuel — pas de deploy auto (lock #5).

### Déploiement contrôlé — étape 3 (`docs/release/`, `docs/adr/`)

- [release/CONTRACT_STEP3_DEPLOY_GHA.md](release/CONTRACT_STEP3_DEPLOY_GHA.md) — Contrat de l'étape 3 (déploiement par GitHub Actions + WIF), **FIGÉ v3.6** le 2026-12-20. Porte aussi les règles des agents (D6, D7, D13, D15), reprises dans [../CLAUDE.md](../CLAUDE.md) « RÈGLE A » et [../AGENTS.md](../AGENTS.md).
- [release/L4_STAGING_RUNBOOK.md](release/L4_STAGING_RUNBOOK.md) — L4 staging (WIF, compte de déploiement, environnement GitHub), exécuté par André le 2026-12-06 ; §E phase `recette`, §G contrôle des données avant la recette (point 3 obligatoire).
- [release/STAGING_WORKFLOW.md](release/STAGING_WORKFLOW.md) — Procédure staging : environnements, phases de `deploy.yml`, copie prod → staging, garde-fous.
- [adr/ADR-002-consolidated-deployment-surface.md](adr/ADR-002-consolidated-deployment-surface.md) — Surface de déploiement consolidée : interdiction du déploiement direct, gardes de `test:deploy`.

### Admin runbooks (`docs/admin/`)

- Aucun runbook actif. L'ancienne procédure de suppression manuelle de données en prod (`CLEAN-FIREBASE-DATABASE.md`) est archivée depuis le 2026-12-20 : [archive/admin/CLEAN-FIREBASE-DATABASE.md](archive/admin/CLEAN-FIREBASE-DATABASE.md).

### Agent knowledge base (`docs/agent_knowledge/`)

- [agent_knowledge/README.md](agent_knowledge/README.md) — Knowledge base guide.
- [agent_knowledge/project_learnings.md](agent_knowledge/project_learnings.md) — Cross-sprint project learnings.
- [agent_knowledge/review_checklist.md](agent_knowledge/review_checklist.md) — Code review checklist.
- [agent_knowledge/test_requirements.md](agent_knowledge/test_requirements.md) — Testing standards.

### Setup (`docs/setup/`)

- [setup/AGENT_SYSTEM_SETUP.md](setup/AGENT_SYSTEM_SETUP.md) — Agent system setup.

### Guides (`docs/guides/`)

- [guides/installation.md](guides/installation.md) — Project installation.
- [guides/DEPLOYMENT_GUIDE.md](guides/DEPLOYMENT_GUIDE.md) — Page de statut de déploiement (sécurisée 2026-07-22 : aucune procédure directe copiable ; seul le preflight local existe).
- [guides/agents-readme-fr.md](guides/agents-readme-fr.md) — Agents README (FR).
- [guides/download-guide-fr.md](guides/download-guide-fr.md) — Download guide (FR).

### Orchestrator sprint pack (`docs/orchestrator_sprints/`)

**Meta & runner** :

- [orchestrator_sprints/README.md](orchestrator_sprints/README.md) — Sprint pack index avec séquence verrouillée.
- [orchestrator_sprints/GLOBAL_EXECUTION_CONTRACT.md](orchestrator_sprints/GLOBAL_EXECUTION_CONTRACT.md) — Cross-sprint locked decisions and rules.
- [orchestrator_sprints/CLAUDE_RUNNER_PROMPT.md](orchestrator_sprints/CLAUDE_RUNNER_PROMPT.md) — Master prompt for Claude to drive sprints via the orchestrator.
- [orchestrator_sprints/SPRINT_2A3_RUNNER_PROMPT.md](orchestrator_sprints/SPRINT_2A3_RUNNER_PROMPT.md) — Prompt dédié pour lancer Sprint 2A.3 via orchestrator avec décisions architecte verrouillées.
- [orchestrator_sprints/SPRINT_2_SCOPING_PROPOSAL.md](orchestrator_sprints/SPRINT_2_SCOPING_PROPOSAL.md) — Architecte decision splitting monolithic Sprint 2 into 2a/2b (referenced after-the-fact pour 2A.1/2A.2/2A.3).
- [orchestrator_sprints/SPRINT_2A_ARCHITECT_REVIEW_FINDINGS.md](orchestrator_sprints/SPRINT_2A_ARCHITECT_REVIEW_FINDINGS.md) — 3 findings critiques post-Sprint-2a (audit trail).

**Sprints closed** :

- [orchestrator_sprints/SPRINT_0_DOC_FREEZE_TASK.md](orchestrator_sprints/SPRINT_0_DOC_FREEZE_TASK.md) — ✅ Sprint 0 (doc freeze, 2026-05-12).
- [orchestrator_sprints/SPRINT_1_MSISDN_HARDENING_TASK.md](orchestrator_sprints/SPRINT_1_MSISDN_HARDENING_TASK.md) — ✅ Sprint 1 (MSISDN hardening 3.2c-β, 2026-05-12).
- [orchestrator_sprints/SPRINT_2A_LICENSE_BACKEND_TASK.md](orchestrator_sprints/SPRINT_2A_LICENSE_BACKEND_TASK.md) — ✅ Sprint 2a (F-LICENSE backend foundation, 2026-05-12) + correction 2A.1/2A.2.
- [orchestrator_sprints/SPRINT_2A1_SECURITY_CORRECTION_TASK.md](orchestrator_sprints/SPRINT_2A1_SECURITY_CORRECTION_TASK.md) — ✅ Sprint 2A.1 (3 findings critiques, 2026-05-12).
- [orchestrator_sprints/SPRINT_2A2_ARCHITECT_FOLLOWUP_TASK.md](orchestrator_sprints/SPRINT_2A2_ARCHITECT_FOLLOWUP_TASK.md) — ✅ Sprint 2A.2 (6 findings additionnels, doc + tests paramétrisés + fail-closed + contract corrections, 2026-05-12).
- [orchestrator_sprints/SPRINT_2A3_REGISTRATION_BACKEND_OWNED_TASK.md](orchestrator_sprints/SPRINT_2A3_REGISTRATION_BACKEND_OWNED_TASK.md) — ✅ Sprint 2A.3 + 2A.3.1 (registration backend-owned + LICENSE_REQUIRED signal preservation, 2026-05-12).
- [orchestrator_sprints/SPRINT_2B1_ADMIN_LICENSE_OPS_TASK.md](orchestrator_sprints/SPRINT_2B1_ADMIN_LICENSE_OPS_TASK.md) — ✅ Sprint 2B.1 Admin License Operations + corrections architecte (`setCountryLicenseConfig` callable, admin UI, pharmacy_license_review, dotted-path upsertCountry fix, scope filter test, 22 widget+unit tests, 2026-05-13).
- [orchestrator_sprints/SPRINT_2B2A_PHARMACY_UX_TASK.md](orchestrator_sprints/SPRINT_2B2A_PHARMACY_UX_TASK.md) — ✅ Sprint 2B.2a Pharmacy UX (registration `LICENSE_REQUIRED` handler + `PharmacyLicenseStatusSection` + `LicenseCorrectionDialog` + 21 widget tests, 2026-05-13).
- [orchestrator_sprints/SPRINT_2B2B_MARKETPLACE_ENFORCEMENT_TASK.md](orchestrator_sprints/SPRINT_2B2B_MARKETPLACE_ENFORCEMENT_TASK.md) — ✅ Sprint 2B.2b Marketplace Enforcement (callable `getMarketplacePharmacies` + 18 Jest + rules durcies `allow list: if false` + 5 emulator REQ-2B2B-001..005 + migration `inventory_service` + 4 Dart seam tests, 2026-05-13). **F-LICENSE end-to-end CLOS.**
- [orchestrator_sprints/SPRINT_3_TRIAL_SUBSCRIPTION_TASK.md](orchestrator_sprints/SPRINT_3_TRIAL_SUBSCRIPTION_TASK.md) — ✅ Sprint 3 Trial subscription backend-owned aligned with license verification (`startTrialForPharmacy` helper transactionnel idempotent + wire-up à `createPharmacyRegistration` et `adminVerifyPharmacyLicense` + retrait `SubscriptionCreationService` côté client pour pharmacy + banner `trial_pending_license` sur subscription_screen + rules emulator REQ-3-001..003, 2026-05-14).
- [orchestrator_sprints/SPRINT_4_MEDICINE_REQUESTS_EXCHANGE_TASK.md](orchestrator_sprints/SPRINT_4_MEDICINE_REQUESTS_EXCHANGE_TASK.md) — ✅ Sprint 4 F-BLOC2-P2 Medicine Requests Exchange Mode (helper canonique `exchangePipeline.ts` partagé entre `createExchangeProposal` et nouveau bridge `acceptExchangeRequestOfferIntoCanonicalProposal`, retrait flag MVP purchase-only, `requestMode` strict + `offerType` strict avec parity, `exchangeItem` sous-objet sur les offres exchange, license gate symétrique seller+requester, hold 1 côté à l'accept (`exchangeInventoryItemId` requester only), 87 tests Jest nouveaux + UI Flutter toggles + inventory picker, 2026-05-14, orchestrator run `20260513-235401-167aae`, commit `3ffd67f`). **Contrat complet** : [../f-bloc2-p2-medicine_requests_exchange.md](../f-bloc2-p2-medicine_requests_exchange.md).
- [orchestrator_sprints/SPRINT_5_E2E_CLOSURE_TASK.md](orchestrator_sprints/SPRINT_5_E2E_CLOSURE_TASK.md) — ✅ Sprint 5 E2E Closure (truth cleanup `NEXT_SESSION_EXCHANGE_TESTING.md` stubbed, plan recette 8 scénarios `[release/SPRINT_5_E2E_CLOSURE_PLAN.md]`, script audit Ghana `functions/scripts/auditGhanaLicenseReadiness.mjs` read-only, runbook monitoring 7j `[release/SPRINT_5_MONITORING_7D.md]`, 2026-05-14). **Verdict : CONDITIONAL PASS** — recette staging non encore exécutée ; deploy prod reste gated par cette exécution.

**Référence agrégée (ne plus exécuter directement)** :

- [orchestrator_sprints/SPRINT_2_F_LICENSE_TASK.md](orchestrator_sprints/SPRINT_2_F_LICENSE_TASK.md) — Sprint 2 monolithique original. Conservé pour le target model end-to-end. **Remplacé** par 2a + 2A.1 + 2A.2 + 2A.3 + 2B.1 + 2B.2a + 2B.2b.
- [orchestrator_sprints/SPRINT_2B_LICENSE_UI_TASK.md](orchestrator_sprints/SPRINT_2B_LICENSE_UI_TASK.md) — Sprint 2B monolithique. **Superseded** par 2B.1 + 2B.2a + 2B.2b (décisions architecte 2026-05-13).
- [orchestrator_sprints/SPRINT_2B2_PHARMACY_UX_AND_MARKETPLACE_TASK.md](orchestrator_sprints/SPRINT_2B2_PHARMACY_UX_AND_MARKETPLACE_TASK.md) — Sprint 2B.2 monolithique. **Superseded** par 2B.2a + 2B.2b (verdict architecte B, 2026-05-13).

### Active testing docs (`docs/testing/`)

- [testing/KENYA-MANUAL-TEST-CHECKLIST.md](testing/KENYA-MANUAL-TEST-CHECKLIST.md) — Kenya manual QA checklist.
- [testing/NEXT_SESSION_EXCHANGE_TESTING.md](testing/NEXT_SESSION_EXCHANGE_TESTING.md) — **STALE / legacy historical redirect** (Sprint 5 truth cleanup, 2026-05-14). Doc preserves the old pilot test plan referencing `createExchangeHold` / `exchangeCapture` (dead-code in `index.ts`). **For current E2E recipe, use [release/SPRINT_5_E2E_CLOSURE_PLAN.md](release/SPRINT_5_E2E_CLOSURE_PLAN.md).**
- [testing/CODE_REVIEW_REQUEST_2025-10-21.md](testing/CODE_REVIEW_REQUEST_2025-10-21.md) — Review request (active reference).
- [testing/PILOT_TASK_EXCHANGE_E2E_V1.md](testing/PILOT_TASK_EXCHANGE_E2E_V1.md) — Pilot E2E task contract.
- [testing/PILOT_EXECUTION_PLAN_V1.md](testing/PILOT_EXECUTION_PLAN_V1.md) — Pilot execution plan.
- [testing/PILOT_RUNTIME_PREPARATION_V1.md](testing/PILOT_RUNTIME_PREPARATION_V1.md) — Pilot runtime preparation.
- [testing/PILOT_PRE_IMPLEMENTATION_ANALYSIS_V1.md](testing/PILOT_PRE_IMPLEMENTATION_ANALYSIS_V1.md) — Pilot pre-impl analysis.
- [testing/PILOT_EXECUTION_REPORT_V1.md](testing/PILOT_EXECUTION_REPORT_V1.md) — Pilot execution report (some historical claims now invalidated by 2026-04-22 audit — see `CLAUDE.md`).

---

## ⚠️ What is NOT here

If you're looking for one of these and don't find it, it's in [`docs/archive/`](archive/):

- Session briefings (`NEXT_SESSION_BRIEFING_*`, `SESSION_SUMMARY_*`)
- Scenario test reports (`SCENARIO_1_*`, `SCENARIO_2_*`)
- Pre-cleanup CLAUDE drafts (`CLAUDE_MAIN.md`, `CLAUDE_NEW.md`, `CLAUDE-BACKUP-*.md`)
- Pre-unified app analyses (`UNIFIED_APP_STRATEGY_ANALYSIS.md`, `AUTHENTICATION_MODULE_REFACTORING_ANALYSIS.md`, `PHARMAPP_UNIFIED_AUTH_MODULE_ANALYSIS.md`)
- 2025 reports and changes (`reports/`, `CHANGES_2025-*`, `AGENT_UPDATE_2025-10-21.md`)
- Old setup docs that pointed to deleted `pharmacy_app/courier_app` (`SETUP_FIREBASE`, `SETUP_FIXES`, `firebase-emulator-setup`)
- Old coding-guideline patterns scoped to the deleted apps (`coding_guidelines.md`, `common_mistakes.md`, `pharmapp_patterns.md`)
- Old admin docs scoped to the deleted apps (`CODE_REVIEW_ERRORS.md`, `SECURITY_RESTRICTIONS.md`)
- Feature specs that referenced deleted apps (`FEATURE_SPEC_COUNTRY_CITY_MANAGEMENT.md`)
