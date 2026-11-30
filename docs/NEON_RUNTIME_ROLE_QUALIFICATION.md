# Qualification Neon Production et rôle runtime

**État actuel rapporté : correction de la portée RLS `users` appliquée en Neon Production et post-check catalogue PASS; runtime Vercel NON qualifié.** Cette mise à jour provient du compte rendu utilisateur d'une autre session et n'a pas été vérifiée directement dans cette session. La qualification directe du rôle Neon ne prouve pas que Vercel l'utilise.

## État Neon Production constaté

La migration P1 a été appliquée manuellement à Neon Production après restauration et contrôles de cohérence sur clone. La revue catalogue fournie confirme :

- **11 tables avec RLS et FORCE RLS**, dont les dix tables canoniques (`organizations`, `users`, `projects`, `suppliers`, `supplier_offers`, `cost_items`, `carbon_items`, `risk_items`, `reference_benchmarks`, `audit_logs`) et la table historique `user_sessions`.
- Le catalogue pré-correction rapportait **11 policies**, une par table. Le compte rendu post-commit confirme deux policies sur `users` après l'opération; **12 policies au total sont attendues si les dix autres sont inchangées**, mais le dernier compte-rendu ne donne pas un nouveau décompte global.
- **9 FK composites tenant VALIDATED**, avec colonnes source/cible et ordre conformes, dont celle de `user_sessions` vers `users`.
- Le rôle `truetco_app` a été vérifié par une connexion Neon directe : `current_user = session_user = truetco_app`, `LOGIN`, `NOSUPERUSER`, `NOBYPASSRLS`, non propriétaire des tables. Ces preuves concernent la connexion de contrôle Neon, pas Vercel.

### Correction RLS `users` en Production — PASS rapporté, routes toujours fermées

La revue antérieure a relevé `users_tenant_scope` en `polcmd = '*'` (ALL), avec l'exception Clerk dans `USING`; avec les privilèges DML de `truetco_app`, cela ouvrait une capacité de mutation lorsque le GUC organisationnel était absent et que le sujet Clerk correspondait. Aucun abus n'a été rapporté.

Selon le compte rendu utilisateur reçu après application, le draft `db/migrations/proposed/0004_users_clerk_lookup_policy.sql.draft` a été appliqué à la branche Neon Production `br-bold-leaf-b2eclysi` du projet `frosty-haze-29622521`, après vérification du blob `c0243f9f8c9b62fa33d021a31966a3da1359f3c1`. Les deux policies de `public.users` sont maintenant rapportées comme `users_tenant_scope` (`ALL`, tenant GUC en `USING` et `WITH CHECK`) et `users_clerk_lookup` (`SELECT`, sujet Clerk correspondant uniquement si le GUC organisationnel est absent). RLS/FORCE sont restées actives.

Le post-check rapporté a consulté les catalogues seulement : aucune ligne métier ni aucun test DML Production; rôle `truetco_app`, propriétaire et privilèges inchangés. Aucun changement de rôle, GRANT, donnée ou Vercel n'a été rapporté. Cette preuve est un compte rendu utilisateur d'une autre session; elle n'a pas été vérifiée directement ici. Elle ne qualifie pas Vercel ni ne constitue une preuve de la connexion runtime effective.

Le snapshot manuel indiqué date du 20 novembre, avant les changements P1, et n'est pas un rollback ciblé. Le rollback prévu est fail-closed : supprimer `users_clerk_lookup` et ne conserver qu'une policy tenant `FOR ALL` limitée au GUC organisationnel. **Ne pas restaurer l'ancienne expression `FOR ALL` de 0003**, qui réintroduirait le défaut. Le draft reste hors du répertoire exécutable et du journal Drizzle; la recherche du journal n'a rien trouvé dans les schémas visibles, et sa réconciliation contrôlée demeure requise avant toute prochaine migration.

## Migration et journal Drizzle

La migration P1 initiale a été appliquée manuellement en transactions Neon. Le compte rendu d'exécution antérieur indique qu'aucun backfill n'a été effectué. La revue actuelle confirme que deux offres restent `organization_id IS NULL`, mais précise que le catalogue ne permet pas de prouver l'historique complet des opérations de données.

La recherche catalogue fournie n'a trouvé aucun journal Drizzle dans les schémas visibles. Cela ne prouve pas qu'un journal n'existe pas hors de cette visibilité. **La réconciliation contrôlée du journal reste requise avant toute prochaine migration**; aucun journal n'a été créé, marqué ou réconcilié et aucun draft ne doit être rejoué.

## Rôle Neon et connexion runtime : preuves distinctes

- Le pool runtime (`src/db/runtimeTenantPool.ts`) exige exclusivement `DATABASE_URL_RUNTIME`; il ne retombe pas sur `DATABASE_URL`. Il vérifie le rôle attendu, l'hôte Neon, la base `neondb` et TLS, puis s'ouvre paresseusement.
- Le middleware d'identité tenant et l'adaptateur runtime sont montés dans `server.ts`. Le gate fail-closed reste en place; aucune route métier n'est ouverte.
- La présence de `DATABASE_URL_RUNTIME` et l'identité du rôle réellement utilisé par Vercel ne sont pas établies par la revue Neon. Aucune connexion Vercel runtime n'a été observée.
- Ne pas déduire l'usage de `truetco_app` par Vercel à partir de sa qualification directe sur Neon.

## Limites et conclusion

Les tests PGlite/PostgreSQL locaux et le compte rendu utilisateur des essais isolés portent sur le comportement SQL; ce dernier n'a pas été reproduit indépendamment ici. Aucun de ces éléments ne prouve l'état Vercel ni n'autorise un changement Production. Clerk Production/JWT réel et le parcours Vercel → Neon restent non qualifiés.

**Décision : routes métier fermées.** La correction Production `users` est rapportée comme appliquée avec post-check catalogue PASS, sans DML; elle n'est pas vérifiée indépendamment dans cette session. Avant toute ouverture, établir la connexion runtime réelle sous `truetco_app`, qualifier Clerk et réconcilier le journal avant toute prochaine migration. Aucun changement Vercel ni aucun secret n'ont été manipulés dans cette PR.
