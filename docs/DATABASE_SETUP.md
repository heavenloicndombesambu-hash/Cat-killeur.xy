# Base de données — comptes, progression et vraies parties

## Le blocage actuel, en simple
Sur Render, le service web CAT KILLEUR n'a pas encore la variable `DATABASE_URL`. Sans elle :
- les comptes, la boutique, le passe, les amis et la progression répondent 503 ;
- **mais les vraies parties multijoueur se lancent quand même en mode invité** (pseudo temporaire, sans compte) : créer un salon, partager le code, rejoindre, lancer. Les salons invités vivent en mémoire et disparaissent au redémarrage du serveur.

Une base PostgreSQL Render gratuite de test existe en région Frankfurt ; elle expire le **22 janvier 2027**. Prévoir migration ou changement de formule avant cette date, sinon comptes et progression seront perdus.

## Procédure exacte pour raccorder la base sur Render (à faire avec le créateur)
1. Ouvrir https://dashboard.render.com et se connecter.
2. Ouvrir la base PostgreSQL du projet → onglet **Info** (ou **Connect**) → copier l'**Internal Database URL** (chaîne interne, commence par `postgresql://`). Ne jamais la coller dans un message, un chat ou GitHub.
3. Ouvrir le service web CAT KILLEUR → **Environment** → **Add Environment Variable** :
   - `DATABASE_URL` = la chaîne interne copiée à l'étape 2 ;
   - `NODE_ENV` = `production` (active le cookie de session Secure).
4. Vérifier dans **Settings** du service : Build Command `npm install`, Start Command `npm start`, branche `main`, déploiement automatique activé.
5. **Manual Deploy → Deploy latest commit** (ou attendre le redéploiement automatique après l'ajout des variables).
6. Ouvrir les **Logs** : on doit lire « CAT KILLEUR — schéma PostgreSQL prêt. » Le serveur applique `database/schema.sql` tout seul au démarrage (commandes idempotentes, rejouables sans danger).
7. Tester : ouvrir le jeu, créer un compte, créer un salon, rejoindre avec un deuxième appareil/navigateur, lancer une partie. Vérifier `GET /health` : `database: true`.

## Données
- `accounts` : pseudo unique, hash scrypt, modération.
- `player_profiles` : Cataris, XP, niveau, victoires/défaites, skin/animal/accessoire/décoration équipés, réglages.
- `shop_items` (catégories skin/pet/accessory/decoration + récompenses de passe non vendables) et `player_inventory`.
- `friend_requests`, `room_invitations`.
- `battle_pass_progress` : XP, niveau, premium, niveaux réclamés (gratuit/premium).
- `currency_ledger` : historique des mouvements de Cataris.
- `account_sessions` : hash des jetons de session.
- `game_rooms`, `game_sessions`, `game_events`, `match_history` : salons, parties, événements, historique et XP après match.

## Règles de sécurité implémentées
1. Mots de passe hachés scrypt côté serveur, jamais en clair.
2. Le serveur ne croit jamais le client pour solde, niveau, propriété ou droits.
3. Achats et réclamations de passe en transactions SQL avec verrouillage du profil.
4. Pseudos normalisés, unicité sur `username_normalized`.
5. Sessions : cookie HttpOnly, SameSite=Lax, Secure en production, jeton aléatoire dont seul le hash est stocké.
6. CSRF : les requêtes mutantes exigent l'en-tête `X-CK-Client` (envoyé par le client officiel) ou une origine identique.
7. Limitation de débit par IP (connexion/inscription strictes, salons et actions de jeu raisonnables), réponse 429 claire.
8. Secrets uniquement en variables d'environnement Render.
