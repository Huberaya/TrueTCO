# P1 — Revue d'isolation tenant, Clerk et RBAC

**État actuel : anomalie de portée détectée dans la policy `users` de Neon Production; runtime applicatif et identité Clerk Production non qualifiés. Aucune route métier n'est ouverte.** Les contrôles structurels RLS ne suffisent pas à qualifier cette policy; les tests locaux ne prouvent pas l'état Production.

## État de sécurité et routes

- `server.ts` monte l'application Express avec Clerk, le middleware d'identité tenant puis le gate API fail-closed. L'adaptateur de pool runtime est paresseux et ne lit que `DATABASE_URL_RUNTIME`; il n'existe aucun fallback vers `DATABASE_URL`.
- `DATABASE_URL_RUNTIME` n'existe pas dans Vercel Production. Aucune connexion Vercel → Neon n'a été vérifiée. La qualification directe du rôle `truetco_app` sur Neon ne démontre pas que Vercel utilise ce rôle.
- Les appels API hors liveness échouent fermé. Seul `GET /api/health` est public; aucun handler métier, ERP, import, export ou endpoint tenant n'est monté. Le middleware tenant ne contourne pas le gate.
- Clerk Production n'est pas qualifié : aucune instance Production ni aucun JWT réel n'a été vérifié. Le code et les tests Clerk locaux qualifient uniquement le chemin logiciel. Clerk Production, JWT live, memberships et RBAC restent différés jusqu'au choix et à l'achat du domaine.
- La matrice RBAC est candidate seulement; aucune permission métier n'est activée. Aucun tenant par défaut ou sélection tenant fournie par le client n'est admis.

## Qualification Neon Production

La migration P1 a été appliquée manuellement sur Neon Production après restauration vérifiée et préflight de cohérence. Les contrôles post-commit ont confirmé :

- **11 tables avec RLS + FORCE RLS**, **11 policies actuellement présentes**, et **9 FK composites tenant VALIDATED**. Les tables sont les dix relations canoniques (`organizations`, `users`, `projects`, `suppliers`, `supplier_offers`, `cost_items`, `carbon_items`, `risk_items`, `reference_benchmarks`, `audit_logs`) ainsi que `user_sessions`, table historique absente du baseline local.
- Une revue récente a trouvé que la policy `users_tenant_scope` utilise `polcmd = ALL` et inclut la condition de lookup Clerk dans `USING`. Lorsque le GUC organisation est vide et le sujet Clerk correspond, cette policy peut autoriser DELETE/UPDATE selon les privilèges SQL; le `WITH CHECK` ne protège pas DELETE. Aucune opération de suppression réelle n'a été exécutée. Dix policies ordinaires passent la revue fournie; la portée de la policy `users` est **FAIL**.
- Le rôle `truetco_app` a été vérifié directement en Production comme `LOGIN`, `NOSUPERUSER`, `NOBYPASSRLS` et non propriétaire des tables. Il dispose des droits DML attendus, sans `TRUNCATE`, `REFERENCES`, `TRIGGER` ni appartenance à un autre rôle. Cette preuve n'implique pas que Vercel utilise ce rôle.
- La correction candidate sépare la policy tenant `FOR ALL` et le lookup Clerk `FOR SELECT`; elle donnera 12 policies attendues au total. Selon un compte rendu fourni par l'utilisateur, le draft `0004` a passé des tests syntaxiques et fonctionnels avec données synthétiques sur une branche Neon isolée, y compris le lookup du sujet, les refus sans tenant et le CRUD tenant. Les données ont été nettoyées et la branche conservée. Ce résultat est rapporté, non reproduit indépendamment ici; le draft n'est pas appliqué en Production.

La structure RLS et le rôle sont constatés, mais l'isolation Production ne peut pas être qualifiée entièrement avant correction en Production et revalidation après application autorisée. Aucun réglage Neon ou Vercel n'est changé par la PR. Voir [`NEON_RUNTIME_ROLE_QUALIFICATION.md`](./NEON_RUNTIME_ROLE_QUALIFICATION.md) et [`P1_PRODUCTION_PREFLIGHT_2026-11-20.md`](./P1_PRODUCTION_PREFLIGHT_2026-11-20.md).

## Données historiques et migration

Les deux offres historiques dont `organization_id` est NULL sont toujours présentes et restent invisibles au rôle runtime sous RLS. Les comptes rendus antérieurs indiquent qu'aucun backfill n'a été appliqué, mais la revue catalogue actuelle ne prouve pas l'historique complet des opérations. Aucun mapping arbitraire n'est proposé; toute attribution future requiert une source d'autorité et une validation explicite.

Le draft `0003_p1_tenant_scope.sql.draft` reste hors du journal Drizzle et des scripts exécutables; il correspond à la migration appliquée manuellement et contient la policy `users` à corriger. Le nouveau draft `0004_users_clerk_lookup_policy.sql.draft` propose uniquement de scinder cette policy; il est non exécutable et n'a pas été appliqué en Production. **La réconciliation contrôlée du journal Drizzle est requise avant toute prochaine migration**; aucun journal n'est modifié et aucun runner ne doit réexécuter ces drafts.

## Chemin d'identité et contexte SQL préparé

1. Le SDK Clerk vérifie côté serveur la session et ses claims. Le middleware d'identité lit uniquement le sujet Clerk vérifié, jamais l'organisation ou le rôle envoyés par le client.
2. `findActiveTenantMembership` cherche une adhésion locale unique et active à partir de ce sujet; absence, ambiguïté ou panne échoue fermé.
3. `withTenantSqlTransaction` utilise un client réservé, ouvre une transaction, définit les GUC d'organisation/utilisateur/Clerk en mode transaction-local, revalide l'adhésion, exécute le travail puis commit/rollback et libère le client.
4. Ces composants sont montés/préparés, mais aucun handler métier ne les utilise actuellement : gate après identité toujours fermé, aucune connexion Vercel à Neon vérifiée, aucune session Clerk réelle qualifiée.

## Preuves et limites

- Les tests PGlite/PostgreSQL locaux couvrent le draft, la structure, les policies, les FK composites, les cas tenant A/B, les transactions simulées et les refus fail-closed. Ils ne remplacent pas les preuves Neon Production et ne qualifient pas le transport Vercel.
- Les tests Clerk utilisent une signature RSA locale et un issuer de test; ils ne qualifient pas une instance Clerk Production.
- Les checks CI/Preview sont attachés au SHA exact de la tête PR. Une preview n'est pas un déploiement Production et aucun déploiement Production n'est demandé ici.

**Conclusion :** les flags RLS/FORCE, les FK composites et le rôle Neon sont attestés, mais la policy Production `users` échoue à la revue de portée et n'a pas été corrigée. Le draft de correction doit être qualifié isolément avant toute proposition de changement Production. Vercel runtime et Clerk Production ne sont pas qualifiés. Les routes métier restent fermées; les offres historiques restent non attribuées; la réconciliation du journal précède toute prochaine migration.
