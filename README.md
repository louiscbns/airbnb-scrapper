# Airbnb Scraper

Scraper pour récupérer tous les hôtes professionnels d'Airbnb par ville.

## Installation

```bash
npm install
npx playwright install chromium
```

## Tests des XPath

Avant de lancer le scraper complet, il faut identifier les bons XPath sur Airbnb car leur structure HTML peut changer.

### Test simple

```bash
npm run test-xpath
```

Ce script va :
- Ouvrir Airbnb sur une recherche Paris
- Tester différents XPath pour trouver les listings
- Ouvrir un listing et tester les XPath pour les détails
- Ouvrir une page hôte et tester les XPath pour les informations hôte
- Sauvegarder le HTML de la page dans `test-page.html`

### Test détaillé (recommandé)

```bash
npm run test-xpath-detailed
```

Ce script va :
- Tester systématiquement tous les XPath possibles
- Sauvegarder les résultats dans `xpath-test-results.json`
- Afficher les XPath qui fonctionnent avec le nombre d'éléments trouvés
- Extraire des exemples de données pour chaque XPath fonctionnel

## Structure du projet

```
airbnb-scrapper/
├── src/
│   ├── test-xpath.ts              # Test simple des XPath
│   ├── test-xpath-detailed.ts     # Test détaillé avec sauvegarde JSON
│   ├── scraper/                    # Scraper principal (à venir)
│   ├── utils/                      # Utilitaires (à venir)
│   └── models/                     # Modèles de données (à venir)
└── package.json
```

## Prochaines étapes

1. ✅ Tester les XPath sur Airbnb
2. ⏳ Identifier les XPath qui fonctionnent
3. ⏳ Implémenter le scraper avec les bons XPath
4. ⏳ Ajouter la gestion des données (sauvegarde JSON, déduplication)
5. ⏳ Implémenter la navigation sur la carte par zones

