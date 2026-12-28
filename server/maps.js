// Catalogue des cartes CAT KILLEUR (1000x700, vue du dessus).
// Chaque carte a sa disposition de salles, ses obstacles, ses tâches,
// ses points d'apparition et ses passages techniques. Le serveur valide
// les déplacements avec ces obstacles, le client dessine avec ces données.
const freezeDeep = value => {
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) freezeDeep(item);
    Object.freeze(value);
  }
  return value;
};
const room = (x, y, w, h, name, color) => ({ x, y, w, h, name, color });
const task = (id, name, roomName, x, y) => ({ id, name, room: roomName, reward: 1, x, y });

// Meubles placés dans chaque salle, alignés sur le dessin du client.
function furniture(rooms, labels, color) {
  const obstacles = [];
  rooms.forEach((r, index) => {
    const label = labels[index % labels.length];
    obstacles.push({ x: r.x + 28, y: r.y + 74, w: 56, h: 28, label, color });
    obstacles.push({ x: r.x + r.w - 84, y: r.y + 74, w: 56, h: 28, label, color });
    if (r.w >= 300) obstacles.push({ x: r.x + r.w / 2 - 28, y: r.y + 74, w: 56, h: 28, label, color });
  });
  return obstacles;
}
function buildMap(def) {
  const obstacles = [...furniture(def.rooms, def.furniture, def.furnitureColor), ...def.extraObstacles];
  return freezeDeep({ ...def, obstacles });
}

// Disposition historique des 3 premières cartes (géométrie inchangée).
const classicRooms = names => [
  room(28, 28, 270, 220, names[0], null), room(702, 28, 270, 220, names[1], null),
  room(28, 452, 270, 220, names[2], null), room(702, 452, 270, 220, names[3], null)
];
const classicObstacles = () => {
  const obstacles = [];
  for (const r of [{ x: 28, y: 28 }, { x: 702, y: 28 }, { x: 28, y: 452 }, { x: 702, y: 452 }]) {
    for (let i = 0; i < 3; i++) obstacles.push({ x: r.x + 34 + i * 66, y: r.y + 72, w: 42, h: 26, label: "Bureau", color: "#8d6e63" });
  }
  obstacles.push({ x: 432, y: 307, w: 136, h: 86, label: "Fontaine", color: "#29b6f6" });
  for (const [cx, cy] of [[315, 90], [680, 100], [320, 590], [680, 585], [900, 350], [100, 350]]) {
    obstacles.push({ x: cx - 17, y: cy - 17, w: 34, h: 34, label: "Arbre", color: "#00c853" });
  }
  return obstacles;
};
const classicSpawns = [{ x: 500, y: 180 }, { x: 400, y: 180 }, { x: 600, y: 180 }, { x: 500, y: 520 }, { x: 400, y: 520 }, { x: 600, y: 520 }];
const classicVents = [{ x: 70, y: 60 }, { x: 930, y: 60 }, { x: 70, y: 640 }, { x: 930, y: 640 }, { x: 500, y: 180 }];

const RAW_MAP_CATALOG = [
  {
    name: "École abandonnée", tagline: "Couloirs poussiéreux et fontaine centrale", decor: "dust",
    palette: { floor: "#283593", tile1: "#303f9f", tile2: "#26327e", path: "#5e6fd6", accent: "#80deea", roomColors: ["#3949ab", "#00838f", "#6a1b9a", "#1565c0"] },
    center: { x: 385, y: 255, w: 230, h: 190, label: "CAT AND COW · CAMPUS", color: "#4a9eb0" },
    rooms: classicRooms(["SALLE DE CLASSE", "BIBLIOTHÈQUE", "COUR CENTRALE", "LABORATOIRE"]),
    obstacles: classicObstacles(), spawns: classicSpawns, vents: classicVents,
    sabotagePoints: { cantine: { x: 837, y: 185 }, electricite: { x: 500, y: 120 } },
    tasks: [
      task("classer-livres", "Classer les livres", "Bibliothèque", 163, 185),
      task("reparer-lumiere", "Réparer la lumière", "Couloir", 500, 120),
      task("ranger-cantine", "Ranger la cantine", "Cantine", 837, 185),
      task("arroser-plantes", "Arroser les plantes", "Cour", 500, 485),
      task("nettoyer-aquarium", "Nettoyer l'aquarium", "Salle humide", 163, 615),
      task("trier-cahiers", "Trier les cahiers", "Salle 1", 70, 60),
      task("reparer-horloge", "Régler l'horloge", "Salle 2", 837, 60),
      task("ranger-cartons", "Ranger les cartons", "Réserve", 837, 615)
    ]
  },
  {
    name: "Hôtel cinq étoiles", tagline: "Suites royales et jardin intérieur", decor: "sparkles",
    palette: { floor: "#3b2a5e", tile1: "#46336e", tile2: "#37285a", path: "#8a6fd6", accent: "#ffd54f", roomColors: ["#7c4dff", "#00acc1", "#ec407a", "#5e35b1"] },
    center: { x: 385, y: 255, w: 230, h: 190, label: "GRAND HÔTEL CAT AND COW", color: "#d2b37b" },
    rooms: classicRooms(["SUITE ROYALE", "BIBLIOTHÈQUE VIP", "JARDIN INTÉRIEUR", "AQUARIUM"]),
    obstacles: classicObstacles(), spawns: classicSpawns, vents: classicVents,
    sabotagePoints: { cantine: { x: 837, y: 185 }, electricite: { x: 500, y: 120 } },
    tasks: [
      task("preparer-suite", "Préparer la suite royale", "Suite royale", 163, 185),
      task("allumer-lustres", "Allumer les lustres", "Hall", 500, 120),
      task("servir-petit-dejeuner", "Servir le petit déjeuner", "Restaurant", 837, 185),
      task("tailler-rosiers", "Tailler les rosiers", "Jardin intérieur", 500, 485),
      task("nourrir-poissons", "Nourrir les poissons", "Aquarium", 163, 615),
      task("plier-serviettes", "Plier les serviettes", "Suite royale", 70, 60),
      task("polir-clefs", "Polir les clefs dorées", "Réception", 837, 60),
      task("ranger-bagages", "Ranger les bagages", "Conciergerie", 837, 615)
    ]
  },
  {
    name: "Monde sous-marin", tagline: "Dômes de corail et bulles lumineuses", decor: "bubbles",
    palette: { floor: "#0d3b66", tile1: "#14508a", tile2: "#0f4475", path: "#1b9aaa", accent: "#a7f5ec", roomColors: ["#00b4d8", "#4361ee", "#06d6a0", "#7209b7"] },
    center: { x: 385, y: 255, w: 230, h: 190, label: "STATION ABYSSALE CAT AND COW", color: "#58c4d0" },
    rooms: classicRooms(["DÔME CORAIL", "LABORATOIRE MARIN", "RÉCIF LUMINEUX", "CENTRALE OCÉANIQUE"]),
    obstacles: classicObstacles(), spawns: classicSpawns, vents: classicVents,
    sabotagePoints: { cantine: { x: 837, y: 185 }, electricite: { x: 500, y: 120 } },
    tasks: [
      task("compter-coraux", "Compter les coraux", "Dôme corail", 163, 185),
      task("recharger-phares", "Recharger les phares", "Couloir marin", 500, 120),
      task("analyser-eau", "Analyser l'eau", "Laboratoire marin", 837, 185),
      task("guider-tortues", "Guider les tortues", "Récif lumineux", 500, 485),
      task("nettoyer-hublots", "Nettoyer les hublots", "Dôme corail", 163, 615),
      task("ranger-coquillages", "Ranger les coquillages", "Récif lumineux", 70, 60),
      task("verifier-turbines", "Vérifier les turbines", "Centrale océanique", 837, 60),
      task("remplir-oxygene", "Remplir les bouteilles d'oxygène", "Centrale océanique", 837, 615)
    ]
  },

  // ---- 6 nouvelles cartes ----
  buildMap({
    name: "Station spatiale chat", tagline: "Réacteur, sas et serre en orbite", decor: "stars",
    palette: { floor: "#141b3d", tile1: "#1b2450", tile2: "#111736", path: "#3d5a99", accent: "#7ee8fa", roomColors: ["#283593", "#00695c", "#4527a0", "#2e7d32", "#1565c0", "#6a1b9a"] },
    center: { x: 430, y: 285, w: 140, h: 130, label: "NOYAU DE LA STATION", color: "#00bcd4" },
    rooms: [
      room(24, 24, 280, 200, "RÉACTEUR", null), room(360, 24, 280, 170, "NAVIGATION", null), room(696, 24, 280, 200, "SAS", null),
      room(24, 476, 280, 200, "SERRE", null), room(360, 506, 280, 170, "CANTINE ORBITALE", null), room(696, 476, 280, 200, "MÉDICAL", null)
    ],
    furniture: ["Console", "Écran", "Caisse", "Plante", "Table", "Lit"], furnitureColor: "#546e7a",
    extraObstacles: [{ x: 430, y: 285, w: 140, h: 130, label: "Noyau", color: "#00bcd4" }, { x: 150, y: 320, w: 34, h: 34, label: "Robot", color: "#90a4ae" }, { x: 816, y: 320, w: 34, h: 34, label: "Robot", color: "#90a4ae" }],
    spawns: [{ x: 500, y: 235 }, { x: 500, y: 465 }, { x: 330, y: 350 }, { x: 670, y: 350 }, { x: 164, y: 270 }, { x: 836, y: 270 }],
    vents: [{ x: 70, y: 60 }, { x: 930, y: 60 }, { x: 70, y: 640 }, { x: 930, y: 640 }, { x: 500, y: 235 }],
    sabotagePoints: { cantine: { x: 500, y: 640 }, electricite: { x: 164, y: 180 } },
    tasks: [
      task("stabiliser-reacteur", "Stabiliser le réacteur", "Réacteur", 164, 180),
      task("tracer-route", "Tracer la route", "Navigation", 500, 150),
      task("verifier-sas", "Vérifier le sas", "Sas", 836, 180),
      task("arroser-serre", "Arroser la serre", "Serre", 164, 632),
      task("preparer-repas-orbital", "Préparer les repas", "Cantine orbitale", 500, 640),
      task("scanner-chat", "Scanner un chat", "Médical", 836, 632),
      task("recharger-batteries", "Recharger les batteries", "Réacteur", 70, 60),
      task("nettoyer-hublot-station", "Nettoyer le hublot", "Navigation", 930, 60)
    ]
  }),
  buildMap({
    name: "Château hanté", tagline: "Salle du trône, crypte et bougies", decor: "sparkles",
    palette: { floor: "#241a33", tile1: "#2e2142", tile2: "#1e152b", path: "#5e4a7a", accent: "#ffb74d", roomColors: ["#6a1b9a", "#37474f", "#4a148c", "#263238", "#7b1fa2", "#33691e"] },
    center: { x: 445, y: 295, w: 110, h: 110, label: "STATUE DU ROI CHAT", color: "#8e24aa" },
    rooms: [
      room(24, 24, 260, 260, "SALLE DU TRÔNE", null), room(340, 24, 320, 150, "DONJON", null), room(716, 24, 260, 260, "BIBLIOTHÈQUE", null),
      room(24, 416, 260, 260, "CRYPTE", null), room(340, 526, 320, 150, "JARDIN DE NUIT", null), room(716, 416, 260, 260, "CUISINE", null)
    ],
    furniture: ["Trône", "Chaîne", "Étagère", "Tombeau", "Buisson", "Marmite"], furnitureColor: "#6d4c41",
    extraObstacles: [{ x: 445, y: 295, w: 110, h: 110, label: "Statue", color: "#8e24aa" }, { x: 330, y: 333, w: 34, h: 34, label: "Bougie", color: "#ffb74d" }, { x: 636, y: 333, w: 34, h: 34, label: "Bougie", color: "#ffb74d" }],
    spawns: [{ x: 500, y: 225 }, { x: 500, y: 475 }, { x: 300, y: 350 }, { x: 700, y: 350 }, { x: 154, y: 330 }, { x: 846, y: 330 }],
    vents: [{ x: 70, y: 60 }, { x: 930, y: 60 }, { x: 70, y: 640 }, { x: 930, y: 640 }, { x: 500, y: 225 }],
    sabotagePoints: { cantine: { x: 846, y: 632 }, electricite: { x: 500, y: 140 } },
    tasks: [
      task("polir-trone", "Polir le trône", "Salle du trône", 154, 240),
      task("sonner-cloche", "Sonner la cloche", "Donjon", 500, 140),
      task("ranger-grimoires", "Ranger les grimoires", "Bibliothèque", 846, 240),
      task("allumer-bougies", "Allumer les bougies", "Crypte", 154, 632),
      task("tailler-ronces", "Tailler les ronces", "Jardin de nuit", 500, 558),
      task("preparer-soupe", "Préparer la soupe", "Cuisine", 846, 632),
      task("epousseter-armure", "Épousseter l'armure", "Salle du trône", 70, 60),
      task("fermer-cercueils", "Fermer les cercueils", "Crypte", 70, 640)
    ]
  }),
  buildMap({
    name: "Plage et port", tagline: "Phare, cabanes et marché aux poissons", decor: "sparkles",
    palette: { floor: "#0f4c5c", tile1: "#14657a", tile2: "#0d4250", path: "#e9c46a", accent: "#ffe082", roomColors: ["#e76f51", "#2a9d8f", "#f4a261", "#264653", "#e9c46a", "#219ebc"] },
    center: { x: 400, y: 290, w: 200, h: 120, label: "GRANDE PLAGE", color: "#f4d35e" },
    rooms: [
      room(24, 24, 320, 240, "PHARE", null), room(656, 24, 320, 180, "TERRASSE", null),
      room(24, 300, 240, 180, "CABANES", null), room(736, 240, 240, 240, "PORT", null),
      room(24, 516, 320, 160, "MARCHÉ AUX POISSONS", null), room(656, 516, 320, 160, "ATELIER BATEAUX", null)
    ],
    furniture: ["Lampe", "Parasol", "Hamac", "Caisse", "Étal", "Bateau"], furnitureColor: "#bc6c25",
    extraObstacles: [{ x: 400, y: 290, w: 200, h: 120, label: "Parasol géant", color: "#e76f51" }, { x: 500, y: 120, w: 34, h: 34, label: "Palmier", color: "#2a9d8f" }, { x: 500, y: 546, w: 34, h: 34, label: "Palmier", color: "#2a9d8f" }],
    spawns: [{ x: 500, y: 230 }, { x: 500, y: 470 }, { x: 320, y: 350 }, { x: 680, y: 350 }, { x: 184, y: 270 }, { x: 816, y: 180 }],
    vents: [{ x: 70, y: 60 }, { x: 930, y: 60 }, { x: 70, y: 640 }, { x: 930, y: 640 }, { x: 500, y: 230 }],
    sabotagePoints: { cantine: { x: 184, y: 640 }, electricite: { x: 184, y: 220 } },
    tasks: [
      task("allumer-phare", "Allumer le phare", "Phare", 184, 220),
      task("servir-glaces", "Servir les glaces", "Terrasse", 816, 168),
      task("plier-hamacs", "Plier les hamacs", "Cabanes", 144, 444),
      task("nouer-cordages", "Nouer les cordages", "Port", 856, 444),
      task("trier-poissons", "Trier les poissons", "Marché aux poissons", 184, 640),
      task("peindre-bateau", "Peindre un bateau", "Atelier bateaux", 816, 640),
      task("ramasser-coquillages", "Ramasser les coquillages", "Grande plage", 500, 470),
      task("gonfler-bouees", "Gonfler les bouées", "Port", 930, 276)
    ]
  }),
  buildMap({
    name: "Forêt enchantée", tagline: "Cabane, clairière et grotte aux lucioles", decor: "leaves",
    palette: { floor: "#123524", tile1: "#18452f", tile2: "#0e2c1e", path: "#7a9b4e", accent: "#ccff90", roomColors: ["#2e7d32", "#558b2f", "#00695c", "#33691e", "#43a047", "#1b5e20"] },
    center: { x: 410, y: 260, w: 180, h: 180, label: "CLAIRIÈRE", color: "#66bb6a" },
    rooms: [
      room(24, 24, 240, 300, "CABANE", null), room(300, 24, 400, 170, "CAMPEMENT", null), room(736, 24, 240, 300, "GROTTE", null),
      room(24, 376, 240, 300, "RUISSEAU", null), room(300, 506, 400, 170, "VERGER", null), room(736, 376, 240, 300, "ARBRES ANCIENS", null)
    ],
    furniture: ["Table", "Tente", "Cristal", "Pont", "Panier", "Racine"], furnitureColor: "#5d4037",
    extraObstacles: [{ x: 410, y: 260, w: 180, h: 180, label: "Grand chêne", color: "#2e7d32" }, { x: 330, y: 333, w: 34, h: 34, label: "Champignon", color: "#ef5350" }, { x: 636, y: 333, w: 34, h: 34, label: "Champignon", color: "#ef5350" }],
    spawns: [{ x: 500, y: 230 }, { x: 500, y: 470 }, { x: 300, y: 350 }, { x: 700, y: 350 }, { x: 144, y: 350 }, { x: 856, y: 350 }],
    vents: [{ x: 70, y: 60 }, { x: 930, y: 60 }, { x: 70, y: 640 }, { x: 930, y: 640 }, { x: 500, y: 230 }],
    sabotagePoints: { cantine: { x: 500, y: 640 }, electricite: { x: 856, y: 280 } },
    tasks: [
      task("ranger-cabane", "Ranger la cabane", "Cabane", 144, 280),
      task("allumer-feu", "Allumer le feu de camp", "Campement", 500, 158),
      task("compter-lucioles", "Compter les lucioles", "Grotte", 856, 280),
      task("traverser-ruisseau", "Nettoyer le ruisseau", "Ruisseau", 144, 632),
      task("cueillir-pommes", "Cueillir les pommes", "Verger", 500, 640),
      task("ecouter-arbres", "Écouter les arbres anciens", "Arbres anciens", 856, 632),
      task("planter-graines", "Planter des graines", "Clairière", 500, 470),
      task("reparer-pont", "Réparer le petit pont", "Ruisseau", 70, 640)
    ]
  }),
  buildMap({
    name: "Centre commercial", tagline: "Boutiques, food court et cinéma", decor: "sparkles",
    palette: { floor: "#2b2d5c", tile1: "#353872", tile2: "#23254c", path: "#f2c14e", accent: "#ff8fab", roomColors: ["#ef476f", "#118ab2", "#06d6a0", "#ffd166", "#9b5de5", "#00bbf9"] },
    center: { x: 420, y: 300, w: 160, h: 100, label: "FONTAINE DU CENTRE", color: "#4cc9f0" },
    rooms: [
      room(24, 24, 440, 190, "BOUTIQUE CHATS", null), room(536, 24, 440, 190, "CINÉMA", null),
      room(24, 250, 280, 200, "LIBRAIRIE", null), room(696, 250, 280, 200, "SALLE DE JEUX", null),
      room(24, 486, 440, 190, "FOOD COURT", null), room(536, 486, 440, 190, "PARKING", null)
    ],
    furniture: ["Rayon", "Siège", "Étagère", "Borne", "Table", "Voiture"], furnitureColor: "#7f5539",
    extraObstacles: [{ x: 420, y: 300, w: 160, h: 100, label: "Fontaine", color: "#4cc9f0" }, { x: 500, y: 240, w: 34, h: 34, label: "Plante", color: "#06d6a0" }, { x: 500, y: 426, w: 34, h: 34, label: "Plante", color: "#06d6a0" }],
    spawns: [{ x: 500, y: 205 }, { x: 500, y: 495 }, { x: 350, y: 350 }, { x: 650, y: 350 }, { x: 244, y: 230 }, { x: 756, y: 230 }],
    vents: [{ x: 70, y: 60 }, { x: 930, y: 60 }, { x: 70, y: 640 }, { x: 930, y: 640 }, { x: 500, y: 205 }],
    sabotagePoints: { cantine: { x: 244, y: 640 }, electricite: { x: 756, y: 178 } },
    tasks: [
      task("plier-vetements", "Plier les vêtements", "Boutique chats", 244, 178),
      task("lancer-film", "Lancer le film", "Cinéma", 756, 178),
      task("ranger-bd", "Ranger les BD", "Librairie", 164, 414),
      task("tester-bornes", "Tester les bornes", "Salle de jeux", 836, 414),
      task("preparer-burgers", "Préparer les burgers", "Food court", 244, 640),
      task("compter-voitures", "Compter les voitures", "Parking", 756, 640),
      task("nettoyer-fontaine", "Nettoyer la fontaine", "Fontaine du centre", 430, 470),
      task("changer-affiches", "Changer les affiches", "Cinéma", 930, 60)
    ]
  }),
  buildMap({
    name: "Laboratoire secret", tagline: "Expériences, chambres froides et serre", decor: "bubbles",
    palette: { floor: "#102a43", tile1: "#173a5a", tile2: "#0c2238", path: "#2ec4b6", accent: "#80ffdb", roomColors: ["#0077b6", "#00b4d8", "#2a9d8f", "#4361ee", "#7209b7", "#06d6a0"] },
    center: { x: 435, y: 280, w: 130, h: 140, label: "CUVE CENTRALE", color: "#2ec4b6" },
    rooms: [
      room(24, 24, 300, 200, "SALLE DES EXPÉRIENCES", null), room(350, 24, 300, 160, "SALLE DES SERVEURS", null), room(676, 24, 300, 200, "CHAMBRES FROIDES", null),
      room(24, 476, 300, 200, "SERRE DE PLANTES", null), room(350, 516, 300, 160, "DÉCONTAMINATION", null), room(676, 476, 300, 200, "BUREAU SECRET", null)
    ],
    furniture: ["Paillasse", "Serveur", "Congélateur", "Plante", "Douche", "Bureau"], furnitureColor: "#455a64",
    extraObstacles: [{ x: 435, y: 280, w: 130, h: 140, label: "Cuve", color: "#2ec4b6" }, { x: 150, y: 333, w: 34, h: 34, label: "Robot", color: "#90a4ae" }, { x: 816, y: 333, w: 34, h: 34, label: "Robot", color: "#90a4ae" }],
    spawns: [{ x: 500, y: 225 }, { x: 500, y: 475 }, { x: 350, y: 350 }, { x: 650, y: 350 }, { x: 174, y: 270 }, { x: 826, y: 270 }],
    vents: [{ x: 70, y: 60 }, { x: 930, y: 60 }, { x: 70, y: 640 }, { x: 930, y: 640 }, { x: 500, y: 225 }],
    sabotagePoints: { cantine: { x: 826, y: 632 }, electricite: { x: 500, y: 148 } },
    tasks: [
      task("melanger-potions", "Mélanger les potions", "Salle des expériences", 174, 188),
      task("redemarrer-serveurs", "Redémarrer les serveurs", "Salle des serveurs", 500, 148),
      task("verifier-temperature", "Vérifier la température", "Chambres froides", 826, 188),
      task("nourrir-plantes", "Nourrir les plantes", "Serre de plantes", 174, 640),
      task("passer-decontamination", "Passer la décontamination", "Décontamination", 500, 640),
      task("cacher-dossier", "Cacher le dossier secret", "Bureau secret", 826, 632),
      task("observer-cuve", "Observer la cuve centrale", "Cuve centrale", 500, 475),
      task("ranger-eprouvettes", "Ranger les éprouvettes", "Salle des expériences", 70, 60)
    ]
  })
];

// Murs épais avec portes : chaque salle est fermée, avec une ou deux
// ouvertures du côté du centre de la carte. Les murs sont de vrais
// obstacles (collisions + ligne de vue), dessinés par le client.
const WALL_THICKNESS = 14;
const DOOR_WIDTH = 120;
function roomWalls(rooms) {
  const walls = [];
  const doors = [];
  const seg = (x, y, w, h) => { if (w > 4 && h > 4) walls.push({ x, y, w, h, label: "Mur", kind: "wall", color: "#232936" }); };
  for (const r of rooms) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const doorSides = new Set();
    if (cx < 430) doorSides.add("right"); else if (cx > 570) doorSides.add("left");
    if (cy < 300) doorSides.add("bottom"); else if (cy > 400) doorSides.add("top");
    if (!doorSides.size) doorSides.add("bottom");
    for (const side of doorSides) {
      doors.push(side === "top" ? { x: cx, y: r.y + 7, side } : side === "bottom" ? { x: cx, y: r.y + r.h - 7, side } : side === "left" ? { x: r.x + 7, y: cy, side } : { x: r.x + r.w - 7, y: cy, side });
    }
    const t = WALL_THICKNESS, gap = DOOR_WIDTH / 2;
    // Haut / bas
    for (const side of ["top", "bottom"]) {
      const y = side === "top" ? r.y : r.y + r.h - t;
      if (doorSides.has(side)) { seg(r.x, y, cx - gap - r.x, t); seg(cx + gap, y, r.x + r.w - cx - gap, t); }
      else seg(r.x, y, r.w, t);
    }
    // Gauche / droite
    for (const side of ["left", "right"]) {
      const x = side === "left" ? r.x : r.x + r.w - t;
      if (doorSides.has(side)) { seg(x, r.y, t, cy - gap - r.y); seg(x, cy + gap, t, r.y + r.h - cy - gap); }
      else seg(x, r.y, t, r.h);
    }
  }
  return { walls, doors };
}
export const MAP_CATALOG = freezeDeep(RAW_MAP_CATALOG.map(map => {
  const { walls, doors } = roomWalls(map.rooms);
  return { ...map, walls, doors, obstacles: [...map.obstacles, ...walls] };
}));

export const MAP_NAMES = Object.freeze(MAP_CATALOG.map(map => map.name));
export const DEFAULT_MAP_NAME = MAP_CATALOG[0].name;
export function getMap(name) {
  return MAP_CATALOG.find(map => map.name === name) || MAP_CATALOG[0];
}
export function normalizeMapName(name) {
  return MAP_NAMES.includes(name) ? name : null;
}
// Données de dessin envoyées au client (sans les tâches, déjà transmises à part).
export function publicMapData(name) {
  const map = getMap(name);
  return {
    name: map.name, tagline: map.tagline, decor: map.decor,
    palette: map.palette, center: map.center, rooms: map.rooms, walls: map.walls, doors: map.doors
  };
}
export function mapCatalogSummary() {
  return MAP_CATALOG.map(map => ({ name: map.name, tagline: map.tagline }));
}
