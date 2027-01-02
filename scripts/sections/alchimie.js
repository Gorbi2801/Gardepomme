// ══════════════════════════════════════════════════════════════════════
//  BOUTIQUE D'ALCHIMIE — fiche de la boutique (tout le fonctionnement est dans boutique.js)
//  Tables : gp_alch_stock, gp_alch_contrats, gp_alch_achats, gp_alch_commandes
// ══════════════════════════════════════════════════════════════════════
const BoutiqueAlchimie = creerBoutique({
  id: 'alch',
  objet: 'BoutiqueAlchimie',
  nom: "Boutique d'Alchimie",
  sections: { commandes: 'alch_commandes', stock: 'alch_stock' },
  fichier: 'boutique_alchimie',   // nom des exports CSV
  produits: { 'Potion': 'Potions', 'Poison': 'Poisons' },
  unites: ['unité', 'fiole', 'flacon', 'botte', 'pincée', 'lot', 'g'],
  textes: {
    introCommandes: "Commandes des clients et contrats avec les fournisseurs de la boutique d'alchimie. La boutique tient sa propre caisse, séparée du Trésor de la baronnie.",
    introStock: "Ingrédients, potions et prix de la boutique d'alchimie. Les livraisons, les réceptions et les préparations mettent le stock à jour tout seuls.",
    caisse: 'Caisse de la boutique',
    chercherCommande: 'Chercher un client, une potion…',
    exClient: 'Ysolde Verchamps',
    exFournisseur: 'Ferme des Hautes-Herbes',
    produitsEnStock: 'Potions & poisons en stock',
    stockVide: 'Aucun article. Ajoute tes ingrédients et tes potions.',
    effets: 'Effets / description',
    recettesVide: "Ajoute d'abord des potions dans l'inventaire (type Potion ou Poison).",
    chercherProduit: 'Chercher une potion',
    aucunProduit: 'Aucune potion sélectionnée.',
    titreDiscord: "Boutique d'Alchimie de Gardepomme",
  },
});
