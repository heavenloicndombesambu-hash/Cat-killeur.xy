# Direction d'interface — CAT KILLEUR

## Principe général

CAT KILLEUR adopte une direction d'interface originale qui combine des qualités d'ergonomie observées dans les jeux de déduction sociale du genre, sans reproduire leurs écrans, illustrations, icônes, textes, compositions exactes ou identité graphique.

## Menu principal

Le menu principal combine deux intentions :
- la lecture immédiate et la navigation simple d'un menu de jeu accessible ;
- une présentation plus riche de l'univers, des modes et des informations du joueur.

Éléments prévus, à implémenter progressivement :
- personnage du joueur mis en scène dans un décor CAT KILLEUR ;
- accès principal clairement hiérarchisés : Jouer, Personnaliser, Boutique, Passe, Amis et Profil ;
- affichage du compte, du niveau et des Cataris sans surcharger l'écran ;
- annonces d'événements et de saison dans un espace distinct ;
- navigation adaptée au tactile sur téléphone et à la souris/clavier sur PC.

## Interfaces de rôles

Les écrans de rôles s'inspirent de la clarté et de la richesse informative de Goose Goose Duck, mais utilisent une présentation propre à CAT KILLEUR.

Chaque fiche de rôle devra afficher, selon les informations autorisées au joueur :
- nom et catégorie du rôle ;
- équipe et objectif ;
- description courte et explication du pouvoir ;
- limites, durée, recharge et conditions d'utilisation lorsqu'elles existent ;
- consignes visuelles accessibles et pictogrammes originaux.

Les informations secrètes ne doivent jamais être révélées aux autres joueurs. Les textes et pouvoirs affichés doivent correspondre à la version des règles validée dans la documentation du jeu. Aucun pouvoir refusé ou non validé ne doit être ajouté.

## Identité visuelle

- Univers original centré sur les chats et les vaches.
- Typographie, palette, icônes, boutons, cartes et animations cohérents sur tous les écrans.
- Aspect soigné, lisible et professionnel, sans effet générique ni imitation directe.
- Animations courtes et utiles ; éviter les effets qui gênent la lecture ou les performances.
- Contrastes et tailles de commandes adaptés aux écrans mobiles.

## Écrans à concevoir

1. Menu principal et navigation.
2. Fiche de rôle et révélation privée du rôle.
3. Salon : joueurs, paramètres et lancement.
4. Interface de partie : tâches, pouvoirs et informations contextuelles.
5. Réunion, discussion et vote.
6. Résultats de partie et progression.
7. Profil, personnalisation, boutique, inventaire et passe.

## Règles d'implémentation

- Ne pas afficher de bouton qui ne mène à aucune fonction réelle.
- Concevoir d'abord les parcours et états d'écran, puis les intégrer au client existant.
- Vérifier les tailles mobiles, le mode paysage pendant la partie et l'accessibilité des commandes.
- Tester les écrans et leurs interactions avant de les déclarer terminés.
- Les références aux jeux existants servent uniquement à décrire une intention d'ergonomie ; tous les éléments finaux doivent être originaux.

## État

Document de direction validé comme guide de conception. Les écrans listés ne sont pas encore implémentés par ce document.
