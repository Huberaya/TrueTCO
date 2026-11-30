# P1 — Revue d'isolation tenant, Clerk et RBAC

**État rapporté : correction de la policy `users` appliquée en Neon Production et post-check catalogue PASS selon un compte rendu utilisateur; runtime applicatif et identité Clerk Production restent non qualifiés. Aucune route métier n'est ouverte.** Cette preuve Production n'a pas été vérifiée indépendamment dans cette session.

## État de sécurité et routes

- `server.ts` monte l'application Express avec Clerk, le middleware d'identité tenant puis le gate API fail-closed. L'adaptateur de pool runtime est paresseux et ne lit que `DATABASE_URL_RUNTIME`; il n'existe aucun fallback vers `DATABASE_URL`.
- `DATABASE_URL_RUNTIME` n'existe pas dans Vercel Production. Aucune connexion Vercel → Neon n'a été vérifiée. La qualification directe du rôle `truetco_app` sur Neon ne démontre pas que Vercel utilise ce rôle.
- Les appels API hors liveness échouent fermé. Seul `GET /api/health` est public; aucun handler métier, ERP, import, export ou endpoint tenant n'est monté. Le middleware tenant ne contourne pas le gate.
- Clerk Production n'est pas qualifié : aucune instance Production ni aucun JWT réel n'a été vérifié. Le code et les tests Clerk locaux qualifient uniquement le chemin logiciel. Clerk Production, JWT live, memberships et RBAC restent différés jusqu'au choix et à l'achat du domaine.
- La matrice RBAC est candidate seulement; aucune permission métier n'est activée. Aucun tenant par défaut ou sélection tenant fournie par le client n'est admis.

## Qualification Neon Production

La migration P1 a été appliquée manuellement sur Neon Production après restauration vérifiée et préflight de cohérence. Les contrôles post-commit ont confirmé :

- **11 tables avec RLS + FORCE RLS**, **11 policies dans le constat pré-correction**, et **9 FK composites tenant VALIDATED**. Les tables sont les dix relations canoniques (`organizations`, `users`, `projects`, `suppliers`, `supplier_offers`, `cost_items`, `carbon_items`, `risk_items`, `reference_benchmarks`, `audit_logs`) ainsi que `user_sessions`, table historique absente du baseline local.
- La revue pré-correction a trouvé `users_tenant_scope` en `ALL`, avec l'exception Clerk dans `USING`; cela ouvrait une capacité de mutation sans contexte tenant. Aucun DELETE réel n'a été exécuté.
- Selon le compte rendu utilisateur reçu depuis une autre session, le draft exact `0004` a ensuite été appliqué à Neon Production dans une transaction unique. Les catalogues confirment deux policies `users`: tenant CRUD `FOR ALL` et lookup Clerk `FOR SELECT`; RLS/FORCE restent actives. Le contrôle rapporté est catalog-only, sans DML ni consultation de lignes.
- Le rôle `truetco_app` est rapporté inchangé (`LOGIN`, `NOSUPERUSER`, `NOBYPASSRLS`, non propriétaire) avec les mêmes privilèges DML et sans `TRUNCATE`. Cette preuve n'implique pas que Vercel utilise ce rôle.
- Le rapport ne donne pas un nouveau décompte global des policies; 12 au total sont attendues si les dix autres policies sont inchangées. L'opération Production et son post-check ne sont pas reproduits indépendamment ici.

La capacité ouverte par l'ancienne définition est rapportée corrigée. Aucune route métier n'est ouverte; runtime Vercel et Clerk Production restent non qualifiés. La correction a été effectuée manuellement hors du code de cette PR; aucun réglage Vercel n'est changé par la PR. Voir [`NEON_RUNTIME_ROLE_QUALIFICATION.md`](./NEON_RUNTIME_ROLE_QUALIFICATION.md) et [`P1_PRODUCTION_PREFLIGHT_2026-11-20.md`](./P1_PRODUCTION_PREFLIGHT_2026-11-20.md).

## Données historiques et migration

Les deux offres historiques dont `organization_id` est NULL sont toujours présentes et restent invisibles au rôle runtime sous RLS. Les comptes rendus antérieurs indiquent qu'aucun backfill n'a été appliqué, mais la revue catalogue actuelle ne prouve pas l'historique complet des opérations. Aucun mapping arbitraire n'est proposé; toute attribution future requiert une source d'autorité et une validation explicite.

Le draft `0003_p1_tenant_scope.sql.draft` reste hors du journal Drizzle et des scripts exécutables; il contient la définition historique de la policy `users` qui a été corrigée séparément. Le draft `0004_users_clerk_lookup_policy.sql.draft`, toujours non exécutable et hors journal, a été appliqué manuellement en Production selon le compte rendu reçu. **La réconciliation contrôlée du journal Drizzle est requise avant toute prochaine migration**; aucun journal n'est modifié et aucun runner ne doit rejouer ces drafts.

## Chemin d'identité et contexte SQL préparé

1. Le SDK Clerk vérifie côté serveur la session et ses claims. Le middleware d'identité lit uniquement le sujet Clerk vérifié, jamais l'organisation ou le rôle envoyés par le client.
2. `findActiveTenantMembership` cherche une adhésion locale unique et active à partir de ce sujet; absence, ambiguïté ou panne échoue fermé.
3. `withTenantSqlTransaction` utilise un client réservé, ouvre une transaction, définit les GUC d'organisation/utilisateur/Clerk en mode transaction-local, revalide l'adhésion, exécute le travail puis commit/rollback et libère le client.
4. Ces composants sont montés/préparés, mais aucun handler métier ne les utilise actuellement : gate après identité toujours fermé, aucune connexion Vercel à Neon vérifiée, aucune session Clerk réelle qualifiée.

## Preuves et limites

- Les tests PGlite/PostgreSQL locaux couvrent le draft, la structure, les policies, les FK composites, les cas tenant A/B, les transactions simulées et les refus fail-closed. Ils ne remplacent pas les preuves Neon Production et ne qualifient pas le transport Vercel.
- Les tests Clerk utilisent une signature RSA locale et un issuer de test; ils ne qualifient pas une instance Clerk Production.
- Les checks CI/Preview sont attachés au SHA exact de la tête PR. Une preview n'est pas un déploiement Production et aucun déploiement Production n'est demandé ici.

**Conclusion :** selon un compte rendu utilisateur, la policy Production `users` est corrigée et son post-check catalogue passe; cette preuve n'a pas été reproduite indépendamment ici et aucun test DML n'a été exécuté en Production. Vercel runtime et Clerk Production restent non qualifiés. Les routes métier restent fermées; les offres historiques restent non attribuées; la réconciliation du journal précède toute prochaine migration.
