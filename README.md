# CAT KILLEUR

Jeu multijoueur original de déduction sociale développé par le studio CAT AND COW.

## État actuel

La première base technique est intégrée :
- page d'accueil web responsive dans `client/` ;
- serveur HTTP Node.js dans `server/` ;
- route `GET /health` pour contrôler la réponse du serveur ;
- scripts npm de démarrage et de vérification syntaxique.

**Le jeu multijoueur n'est pas encore implémenté.** Il n'y a pas encore de comptes, de salons, de synchronisation temps réel, de rôles ni de sauvegarde.

## Architecture cible

- `client/` : interface web et client de jeu.
- `server/` : serveur Node.js, règles autoritaires et temps réel.
- `database/` : schéma et migrations PostgreSQL (à créer).
- `assets/` : ressources graphiques et audio (à créer).
- `docs/` : décisions, architecture, tests et conception.

## Prérequis

- Node.js 20 ou supérieur
- npm

## Démarrage local

Depuis la racine du dépôt :

```bash
npm start
```

Ouvrir ensuite `http://localhost:3000`.

Contrôle de santé : `http://localhost:3000/health`.

Vérification de syntaxe du serveur :

```bash
npm run check
```

## Principes de développement

- Le serveur valide les actions, résultats, monnaies et achats.
- Aucun secret, mot de passe ou clé privée dans Git.
- Une fonctionnalité n'est considérée comme terminée qu'après vérification et tests.
- Les commandes, limites connues et étapes restantes doivent être documentées.
