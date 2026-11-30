# TrueTCO — Qualification RLS Neon Production (20 novembre 2026)

## Résultat

**Migration P1 RLS appliquée sur Neon Production après restauration vérifiée et qualification sur clone.** Aucun backfill n'a été effectué. La migration a été exécutée manuellement dans une transaction Neon unique de 36 statements, sur la branche Production `br-bold-leaf-b2eclysi`.

Cette opération base de données ne signifie pas que l'application est déjà protégée de bout en bout : `neondb_owner` possède `BYPASSRLS`, `DATABASE_URL_RUNTIME` n'est pas configurée sur Vercel Production et aucune connexion runtime réelle n'a été qualifiée. Depuis la rédaction initiale de ce rapport, `server.ts` assemble l'adaptateur du pool `truetco_app` et le middleware d'identité tenant, mais ces contrôles restent bloqués par l'absence de configuration runtime/Clerk qualifiée. Le gate P0 reste fermé et seule la route `GET /api/health` est exposée.

## Sauvegarde et restauration

- Projet Neon : `frosty-haze-29622521`
- Branche Production : `br-bold-leaf-b2eclysi`
- Snapshot manuel : `snap-late-math-b2jhowxo`
- Nom : `pre-p1-tenant-rls-2026-11-20`
- Création : `2026-11-20T01:09:02Z`
- Taille annoncée : 33 251 328 octets
- Pour libérer le quota, branche archivée `vercel-dev` (`br-aged-meadow-b2af85g3`) supprimée avec autorisation explicite.
- Restauration vérifiée : branche temporaire `br-purple-glitter-b2oxw8di`, état `ready`, `restore_status=restored`, source snapshot identique.
- Les 11 comptages Production/clone étaient identiques avant test : organizations 4, users 12, projects 4, suppliers 7, supplier_offers 2, cost_items 0, carbon_items 0, risk_items 0, reference_benchmarks 5, audit_logs 11, user_sessions 6.

## Préflight cohérence avant DDL

- Doublons de `users.clerk_id` non nuls : 0.
- Offres dont projet et fournisseur sont de tenants différents : 0.
- Projets dont le créateur appartient à un autre tenant : 0.
- Audit logs dont l'utilisateur appartient à un autre tenant : 0.
- Audit logs dont le projet appartient à un autre tenant : 0.
- Sessions dont l'utilisateur appartient à un autre tenant : 0.
- Sessions non expirées : 0 (6 sessions, toutes expirées).

## Migration testée sur le clone restauré

La migration P1 de base a été testée sur le clone restauré. Après cette première validation, un complément a été identifié pour la table historique `user_sessions` : sa policy RLS seule ne liait pas encore sa clé `user_id` au même tenant. Le contrôle de cohérence et la FK composite conditionnelle ont été testés sur la branche de qualification existante `br-weathered-tree-b23t34vl`, puis appliqués à Production. Le draft a été mis à jour pour inclure ce contrôle et cette FK.

Résultats :
- 10 tables canoniques + `user_sessions` : RLS activée et FORCE RLS activée (11/11).
- 11 policies attendues présentes.
- 8 FK composites tenant validées sur le clone restauré. La neuvième, conditionnelle à la présence de `user_sessions`, a été testée sur la branche de qualification existante.
- Volumétrie intacte après DDL; aucune donnée supprimée ou backfillée.
- Sous `truetco_app`, sans contexte : 0 organisation, 0 utilisateur, 0 projet, 0 fournisseur, 0 offre, 0 session.
- Sous contexte tenant A : 1 organisation, 7 utilisateurs, 2 projets, 2 fournisseurs, 6 sessions, 0 offre visible.
- UPDATE et DELETE cross-tenant : 0 ligne affectée.
- INSERT d'offre avec projet/fournisseur d'un autre tenant rejeté par FK composite, SQLSTATE 23503; aucune ligne de test résiduelle.
- Le rôle effectif était `current_user=session_user=truetco_app`, sans superuser ni BYPASSRLS.

## Application Production

La migration de base a été exécutée sur Production via une transaction Neon unique (36 statements), puis le complément FK `user_sessions` a été appliqué dans une seconde transaction après préflight de cohérence. Contrôles post-commit :
- 11/11 tables avec `relrowsecurity=true` et `relforcerowsecurity=true`.
- 11/11 policies attendues présentes.
- 9/9 FK composites tenant validées, dont la FK composite des sessions historiques.
- Comptages des 11 tables inchangés.
- Sous `truetco_app`, sans contexte : zéro ligne visible dans les tables contrôlées.
- Sous tenant A : 1 organisation, 7 utilisateurs, 2 projets, 2 fournisseurs, 6 sessions; 0 offre visible.
- Sous tenant B : 1 organisation, 3 utilisateurs, 1 projet, 3 fournisseurs, 0 session; 0 offre visible.
- UPDATE/DELETE cross-tenant : 0 ligne affectée.
- INSERT cross-tenant rejeté par `fk_supplier_offers_project_tenant`, SQLSTATE 23503; zéro ligne de test résiduelle.
- Le propriétaire `neondb_owner` a `rolbypassrls=true` et voit les 4 organisations, 12 utilisateurs et 2 offres. Le rôle runtime `truetco_app` est non-superuser et non-BYPASSRLS.

## Données historiques sans tenant

La colonne `organization_id` a été ajoutée nullable à `supplier_offers`. Les deux offres historiques ont toujours `organization_id IS NULL`. Aucun backfill n'a été effectué. Elles restent visibles au propriétaire BYPASSRLS, mais sont volontairement invisibles sous `truetco_app` jusqu'à décision d'attribution explicite.

Les tables `cost_items`, `carbon_items` et `risk_items` sont vides; leurs nouvelles colonnes tenant sont nullables, sans ligne historique à réconcilier.

## Limites opérationnelles restantes — blocantes avant ouverture métier

1. Vercel Production ne contient toujours pas `DATABASE_URL_RUNTIME`; seuls `DATABASE_URL` et `DATABASE_URL_UNPOOLED` sont configurées. Ne pas remplacer ces variables : Drizzle les utilise pour les tâches existantes.
2. `createRuntimeTenantSqlPool` valide le rôle `truetco_app` et est maintenant monté dans `server.ts` via un adaptateur paresseux; aucune connexion Vercel réelle n'a encore été établie/qualifiée.
3. `createApplication` reçoit maintenant le `tenantIdentityMiddleware` qui résout l'adhésion après Clerk; son gate fail-closed reste monté ensuite et aucune route métier n'est ouverte.
4. `neondb_owner` a `BYPASSRLS`; toute connexion applicative future doit impérativement utiliser `truetco_app`, pas `DATABASE_URL`.
5. Clerk Production reste différé jusqu'au choix/achat du domaine. Aucun JWT Clerk réel, membership Clerk ou RBAC runtime n'est qualifié.
6. Les deux offres historiques nécessitent une attribution tenant validée avant qu'elles soient accessibles sous le rôle runtime.
7. Le draft reste un fichier `.sql.draft`; l'opération Production a été exécutée comme SQL transactionnel manuel et n'a pas été inscrite dans un journal de migrations Drizzle. Une procédure de baseline/reconciliation doit être décidée avant le prochain déploiement de migrations.

**Conclusion au moment du préflight initial :** les flags RLS Production et le rôle non-BYPASSRLS étaient vérifiés au niveau PostgreSQL. Une revue catalogue ultérieure a détecté une anomalie dans la portée de la policy `users`; la qualification logique complète de la RLS est donc en attente de correction isolée et de revalidation. Le middleware tenant reste derrière un gate fail-closed; aucune connexion runtime Vercel ni instance Clerk réelle n'est qualifiée, et les offres historiques restent non attribuées. Aucun changement Vercel/Clerk ni aucune route métier n'ont été activés.

## Addendum — anomalie de portée users et correction proposée

Une revue ultérieure en lecture seule a confirmé que les 11 policies Production sont présentes, mais que `users_tenant_scope` est en mode `ALL`. Son `USING` contient l'exception Clerk de pré-résolution, ce qui étend cette exception aux opérations de mutation quand le GUC organisation est absent et que le GUC Clerk correspond. Le `WITH CHECK` ne couvre pas DELETE. Aucune suppression réelle n'a été exécutée; il s'agit d'une capacité de policy à corriger avant activation métier.

Les dix autres policies ont passé la revue de leurs expressions tenant; les 9 FK composites ont été retrouvées et sont validées. La correction proposée sépare `users_tenant_scope FOR ALL` (tenant uniquement) de `users_clerk_lookup FOR SELECT` (sujet Clerk correspondant). Le compte pré-correction était de 11 policies; 12 au total sont attendues après ajout de la policy SELECT de `users`, si les dix autres restent inchangées.

La recherche du journal Drizzle n'a rien trouvé dans les schémas visibles, sans pouvoir prouver son absence hors visibilité. La réconciliation du journal demeure un prérequis avant toute prochaine migration.

### Compte rendu de qualification isolée reçu ultérieurement

Selon le rapport transmis par l'utilisateur depuis une autre session, le draft `0004` a été appliqué avec succès sur une branche Neon isolée créée depuis Production; aucun changement Production n'a été effectué. Le rôle `truetco_app` existant a été utilisé sans modification de rôle ou de GRANT. Les tests sur utilisateurs/organisation synthétiques ont confirmé le lookup du seul sujet Clerk, refus des écritures sans contexte d'organisation et CRUD tenant fonctionnel avec contexte. Les données synthétiques ont été supprimées; la branche de test est conservée. Ces résultats sont rapportés, pas revérifiés indépendamment dans cette session.

La revue locale du SQL confirme que seules les deux policies de `public.users` sont remplacées et que le DDL est transactionnel. Le rollback post-commit proposé est volontairement fail-closed : supprimer `users_clerk_lookup` et conserver `users_tenant_scope FOR ALL` limitée au GUC organisationnel. Ne pas rétablir l'ancienne expression de 0003 qui réintroduirait l'exception Clerk en `ALL`. À ce stade, le rapport isolé seul ne constituait pas une autorisation d'exécution Production.

### Compte rendu d'application Production reçu ensuite

Selon le nouveau rapport transmis par l'utilisateur, le blob de 0004 a été vérifié puis appliqué à la branche Neon déclarée `production` (`br-bold-leaf-b2eclysi`) dans une transaction unique. Le préflight catalogue aurait confirmé la policy vulnérable attendue, le rôle `truetco_app`, RLS/FORCE et les privilèges existants. Le post-check catalog-only rapporte deux policies `users` avec les expressions attendues, RLS/FORCE toujours actives, et rôle/propriétaire/GRANT inchangés. Aucun DML ni accès à des lignes métier n'a été effectué selon ce rapport.

Le snapshot manuel disponible est signalé comme antérieur à P1 et donc inadapté à un rollback ciblé; le rollback fail-closed du draft n'a pas été utilisé. Cette opération Production est rapportée par l'utilisateur, non vérifiée indépendamment dans cette session. Le nombre global de policies n'a pas été fourni post-commit (12 attendu si les dix autres restent inchangées). Aucune route métier ni connexion Vercel n'est qualifiée par cette opération.
