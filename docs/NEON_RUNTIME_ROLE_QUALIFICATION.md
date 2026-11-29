# Qualification Neon Production et rôle runtime

**État actuel : RLS/FORCE présentes sur 11 tables et rôle `truetco_app` qualifié directement en Production; la revue logique RLS a détecté une anomalie sur `users`; runtime Vercel NON qualifié.** La qualification du rôle Neon ne prouve pas que l'application Vercel l'utilise.

## État Neon Production constaté

La migration P1 a été appliquée manuellement à Neon Production après restauration et contrôles de cohérence sur clone. La revue catalogue fournie confirme :

- **11 tables avec RLS et FORCE RLS**, dont les dix tables canoniques (`organizations`, `users`, `projects`, `suppliers`, `supplier_offers`, `cost_items`, `carbon_items`, `risk_items`, `reference_benchmarks`, `audit_logs`) et la table historique `user_sessions`.
- **11 policies actuellement présentes**, une par table. Les expressions tenant des dix policies non-`users` ont passé la revue fournie; la policy `users_tenant_scope` échoue à la revue de portée (voir ci-dessous).
- **9 FK composites tenant VALIDATED**, avec colonnes source/cible et ordre conformes, dont celle de `user_sessions` vers `users`.
- Le rôle `truetco_app` a été vérifié par une connexion Neon directe : `current_user = session_user = truetco_app`, `LOGIN`, `NOSUPERUSER`, `NOBYPASSRLS`, non propriétaire des tables. Ces preuves concernent la connexion de contrôle Neon, pas Vercel.

### Anomalie RLS sur `users` — activation interdite

La policy Production `users_tenant_scope` est `polcmd = '*'` (ALL). Son `USING` contient une exception de lookup Clerk utilisée lorsque le GUC d'organisation est vide; son `WITH CHECK` limite les nouvelles lignes, mais ne limite pas DELETE. Comme le rôle applicatif a les privilèges DML, **un contexte Clerk sans organisation pourrait autoriser une suppression de la ligne correspondant au sujet Clerk**. Aucun DELETE n'a été exécuté pendant l'audit; il s'agit d'une capacité ouverte par la définition de policy, pas d'une preuve d'exploitation.

La policy Production actuelle ne doit donc pas être qualifiée comme entièrement sûre. Le nombre observé est **11 policies actuelles**; une séparation correcte en policy tenant `FOR ALL` et lookup Clerk `FOR SELECT` donnera **12 policies attendues** (deux pour `users`, une pour chacune des dix autres tables).

Un draft local proposé, `db/migrations/proposed/0004_users_clerk_lookup_policy.sql.draft`, sépare ces droits et reste hors du répertoire exécutable et du journal Drizzle. Il n'a **pas** été appliqué à Neon et n'autorise aucune modification de Production. Sa qualification locale par PGlite ne remplacera pas un test sur une branche Neon isolée avant toute proposition de correction Production.

## Migration et journal Drizzle

La migration P1 initiale a été appliquée manuellement en transactions Neon. Le compte rendu d'exécution antérieur indique qu'aucun backfill n'a été effectué. La revue actuelle confirme que deux offres restent `organization_id IS NULL`, mais précise que le catalogue ne permet pas de prouver l'historique complet des opérations de données.

La recherche catalogue fournie n'a trouvé aucun journal Drizzle dans les schémas visibles. Cela ne prouve pas qu'un journal n'existe pas hors de cette visibilité. **La réconciliation contrôlée du journal reste requise avant toute prochaine migration**; aucun journal n'a été créé, marqué ou réconcilié et aucun draft ne doit être rejoué.

## Rôle Neon et connexion runtime : preuves distinctes

- Le pool runtime (`src/db/runtimeTenantPool.ts`) exige exclusivement `DATABASE_URL_RUNTIME`; il ne retombe pas sur `DATABASE_URL`. Il vérifie le rôle attendu, l'hôte Neon, la base `neondb` et TLS, puis s'ouvre paresseusement.
- Le middleware d'identité tenant et l'adaptateur runtime sont montés dans `server.ts`. Le gate fail-closed reste en place; aucune route métier n'est ouverte.
- La présence de `DATABASE_URL_RUNTIME` et l'identité du rôle réellement utilisé par Vercel ne sont pas établies par la revue Neon. Aucune connexion Vercel runtime n'a été observée.
- Ne pas déduire l'usage de `truetco_app` par Vercel à partir de sa qualification directe sur Neon.

## Limites et conclusion

Les tests PGlite/PostgreSQL locaux vérifient le schéma et le candidat corrigé; ils ne prouvent pas l'état Vercel et ne remplacent pas la validation de la correction sur une branche Neon isolée. Clerk Production/JWT réel et le parcours Vercel → Neon restent non qualifiés.

**Décision : routes métier fermées.** Avant toute ouverture, corriger et tester la policy `users` sur une branche Neon isolée, établir la connexion runtime réelle sous `truetco_app`, qualifier Clerk et réconcilier le journal avant toute prochaine migration. Aucune modification Neon/Vercel, aucun secret ni aucune donnée métier n'ont été manipulés dans cette PR.
