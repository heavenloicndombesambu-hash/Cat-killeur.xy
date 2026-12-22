# CAT KILLEUR

Jeu multijoueur original de déduction sociale développé par le studio CAT AND COW.

## État actuel

La base technique comprend :
- une page d'accueil web responsive dans `client/` ;
- un serveur HTTP Node.js dans `server/index.js` ;
- une route `GET /health` ;
- un test automatisé qui démarre le serveur et vérifie la route de santé et la page d'accueil ;
- une vérification de syntaxe et un workflow GitHub Actions.

**Le jeu multijoueur n'est pas encore implémenté.** Il n'y a pas encore de comptes, de salons, de synchronisation temps réel, de rôles ni de sauvegarde.

## Architecture

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) pour l'organisation cible et l'ordre de développement.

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

## Vérifications

```bash
npm run check
npm test
```

GitHub Actions exécute ces deux commandes lors des push sur `main` et des pull requests vers `main`.

## Principes

- Le serveur valide les actions, résultats, monnaies et achats.
- Aucun secret, mot de passe ou clé privée dans Git.
- Une fonctionnalité n'est terminée qu'après vérification et tests.
- Les limites et étapes restantes sont documentées.
