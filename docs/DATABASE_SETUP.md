# Base de données — comptes et progression

Ce dossier décrit la persistance PostgreSQL de CAT KILLEUR. Une base PostgreSQL Render gratuite de test est disponible en région Frankfurt, mais `DATABASE_URL` n'est pas encore présente dans les variables du service web. Cette base expire le 22 janvier 2027 ; elle est temporaire et ne convient pas à une conservation durable sans migration ou changement de formule avant cette date.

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
5. Les sessions utilisent actuellement un cookie HttpOnly, SameSite=Lax et Secure en production, avec un jeton aléatoire dont seul le hash est stocké. Ajouter une protection CSRF adaptée et renforcer la limitation de débit avant ouverture publique.
6. Les secrets d'administration doivent rester dans les variables d'environnement du service, jamais dans le dépôt.

## Mise en service

- Créer une base PostgreSQL managée et définir `DATABASE_URL` dans les variables privées du service.
- Raccorder la base au service en ajoutant sa chaîne de connexion interne dans `DATABASE_URL` (Render Dashboard → service web → Environment). Au démarrage, le serveur lit `database/schema.sql` et applique les commandes idempotentes automatiquement. Ne jamais publier cette chaîne dans GitHub ou dans un message.
- Les routes présentes couvrent inscription, connexion, déconnexion, profil, historique de matchs, changement de pseudo, demandes d'amis, inventaire, achat et équipement de skins. Le passe affiche la progression, mais les récupérations de récompenses et l'accès Premium restent à implémenter. L'administration sécurisée n'est pas implémentée.
- Tant que `DATABASE_URL` n'est pas défini ou que l'initialisation échoue, les routes de compte répondent 503 et aucun compte persistant ne peut être créé. La création et l'entrée dans les salons exigent également une session de compte.

## État

Schéma préparé avec 22 skins du catalogue validé et sessions persistantes. API compte, boutique, inventaire, historique, demandes d'amis et attribution d'XP après match ajoutées au code. Une base gratuite de test est créée et disponible, mais aucune variable `DATABASE_URL` n'est encore définie sur le service : le schéma n'a donc pas été initialisé par le serveur et aucun compte ne peut encore être créé. La base expire le 22 janvier 2027. Le serveur appliquera automatiquement le schéma quand elle sera raccordée. Les inscriptions/connexions doivent encore être testées après raccordement.
