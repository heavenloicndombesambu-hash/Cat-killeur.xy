# Base de données — comptes et progression

Ce dossier décrit la persistance PostgreSQL de CAT KILLEUR. Une base Render gratuite temporaire a été créée en région Frankfurt. Son raccordement à `DATABASE_URL` du service reste à finaliser depuis le Dashboard Render.

## Données prévues

- `accounts` : pseudo unique, hash du mot de passe, état de modération.
- `player_profiles` : Cataris, XP, niveau, statistiques et skin équipé.
- `shop_items` et `player_inventory` : catalogue et objets possédés.
- `friend_requests` : demandes et relations d'amitié.
- `battle_pass_progress` : progression gratuite/premium par saison.
- `currency_ledger` : historique vérifiable des mouvements de Cataris.
- `moderation_actions` : journal des actions administratives.

## Règles de sécurité à respecter dans l'API

1. Ne jamais enregistrer un mot de passe en clair. Hacher avec scrypt côté serveur (implémenté actuellement).
2. Ne jamais accepter du client le solde final de Cataris, le niveau, la propriété d'un skin ou les droits admin.
3. Exécuter un achat dans une transaction SQL : verrouiller le profil, vérifier le solde et l'absence de doublon, débiter puis ajouter l'objet et une ligne de registre.
4. Normaliser les pseudos côté serveur et appliquer l'unicité sur `username_normalized`.
5. Ajouter limitation de débit, sessions sécurisées, protection CSRF adaptée et validation stricte des entrées.
6. Les secrets d'administration doivent rester dans les variables d'environnement du service, jamais dans le dépôt.

## Mise en service

- Créer une base PostgreSQL managée et définir `DATABASE_URL` dans les variables privées du service.
- Appliquer `schema.sql` avec un outil de migration contrôlé.
- Les routes déjà préparées couvrent inscription, connexion, déconnexion, profil, changement de pseudo, demandes d'amis, inventaire, achat et équipement de skins. Le passe et l'administration sécurisée restent à implémenter.
- Tant que `DATABASE_URL` n'est pas défini ou que l'initialisation échoue, ces routes répondent 503 et aucun compte persistant ne peut être créé. Les salons invités restent temporaires.

## État

Schéma préparé avec 22 skins du catalogue validé et sessions persistantes. API compte, boutique, inventaire et demandes d'amis ajoutée au code. Base gratuite Render créée le 23 décembre 2026 ; chaîne de connexion à ajouter au service. Le serveur applique automatiquement le schéma. Aucun compte n'a été supprimé et le fonctionnement réel des inscriptions/connexions reste à tester après raccordement.
