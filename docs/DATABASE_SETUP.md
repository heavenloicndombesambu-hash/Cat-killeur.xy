# Base de données — comptes et progression

Ce dossier prépare la persistance PostgreSQL de CAT KILLEUR. Le schéma n'est pas encore appliqué à une base de production.

## Données prévues

- `accounts` : pseudo unique, hash du mot de passe, état de modération.
- `player_profiles` : Cataris, XP, niveau, statistiques et skin équipé.
- `shop_items` et `player_inventory` : catalogue et objets possédés.
- `friend_requests` : demandes et relations d'amitié.
- `battle_pass_progress` : progression gratuite/premium par saison.
- `currency_ledger` : historique vérifiable des mouvements de Cataris.
- `moderation_actions` : journal des actions administratives.

## Règles de sécurité à respecter dans l'API

1. Ne jamais enregistrer un mot de passe en clair. Hacher avec Argon2id côté serveur.
2. Ne jamais accepter du client le solde final de Cataris, le niveau, la propriété d'un skin ou les droits admin.
3. Exécuter un achat dans une transaction SQL : verrouiller le profil, vérifier le solde et l'absence de doublon, débiter puis ajouter l'objet et une ligne de registre.
4. Normaliser les pseudos côté serveur et appliquer l'unicité sur `username_normalized`.
5. Ajouter limitation de débit, sessions sécurisées, protection CSRF adaptée et validation stricte des entrées.
6. Les secrets d'administration doivent rester dans les variables d'environnement du service, jamais dans le dépôt.

## Mise en service

- Créer une base PostgreSQL managée et définir `DATABASE_URL` dans les variables privées du service.
- Appliquer `schema.sql` avec un outil de migration contrôlé.
- Implémenter et tester les routes d'inscription, connexion, déconnexion, profil, changement de pseudo, amis, inventaire, achats et passe.
- Tant que ces routes et tests ne sont pas présents, l'interface invitée locale ne constitue pas un vrai compte et aucune donnée n'est synchronisée entre appareils.

## État

Schéma initial préparé. Aucune base n'a été créée ou modifiée et aucun compte n'a été supprimé.
