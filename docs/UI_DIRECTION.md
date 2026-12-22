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

## Référence visuelle fournie — structure des menus

Les captures de référence transmises le 22 décembre 2026 précisent le rendu attendu. Elles servent de repères d'ambiance et d'organisation, pas de modèles à recopier.

### Langage visuel à réinterpréter

- Interface de jeu en panneaux encadrés, avec contours épais, relief discret et séparation nette entre les zones.
- Palette de base à développer autour d'un turquoise lumineux, d'un bleu-vert plus sombre, de gris anthracite et de fonds profonds. Les couleurs finales CAT KILLEUR devront être définies dans un système cohérent.
- Boutons larges et très lisibles, avec pictogramme illustré à gauche et libellé clair.
- Icônes originales et reconnaissables pour Jouer, Inventaire, Boutique, Infos, Compte, Réglages, Amis et les actions de salon.
- Titres expressifs et typographie condensée/étroite pour les grands libellés, accompagnés d'une police très lisible pour les réglages et informations.
- Décors illustrés en arrière-plan des panneaux, avec personnages chats et vaches qui donnent une présence à l'univers.
- Cartes illustrées pour les modes et les cartes ; lignes de salons compactes présentant les informations essentielles.
- Petits indicateurs visuels pour les choix actifs, la région, la capacité, le type de partie, les rôles et l'état du salon.

### Organisation des écrans à reprendre et adapter

1. **Menu principal :** barre supérieure avec profil/état/amis ; navigation verticale à gauche ; grand espace illustré à droite qui peut afficher une scène de l'univers ou des actualités.
2. **Jouer :** choix visuel entre les parcours Local et En ligne, avec des accès secondaires comme Comment jouer et Entraînement si ces modes sont développés.
3. **En ligne :** choix entre créer une partie, entrer un code et trouver une partie.
4. **Trouver une partie :** liste de salons sous forme de lignes/cartes, avec carte, capacité occupée, paramètres importants et bouton d'informations ; filtres et actualisation clairement identifiés.
5. **Créer une partie :** panneau de configuration regroupant mode, carte, capacité, niveau/paramètres de partie, région et options de chat. Les contrôles doivent être fonctionnels et validés.
6. **Salon :** décor jouable visible avec personnages, panneau de code et paramètres, état de confidentialité, liste des joueurs et commandes de l'hôte.
7. **Rôles :** fiches illustrées et informations structurées ; la présentation doit rester originale et respecter la confidentialité des rôles.

### Identité CAT KILLEUR obligatoire

Toutes les icônes, illustrations, personnages, arrière-plans, noms, compositions et animations doivent être créés pour CAT KILLEUR. Les boutons doivent utiliser nos pictogrammes, nos chats et nos vaches, et non les éléments graphiques des jeux de référence. L'objectif est de retrouver une sensation de menu complet, illustré et professionnel, tout en obtenant une interface immédiatement identifiable comme CAT KILLEUR.

### État de cette précision

Cette section formalise la référence visuelle reçue. Elle ne signifie pas que les écrans ou leurs interactions sont déjà codés.
