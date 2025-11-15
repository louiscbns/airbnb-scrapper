# Airbnb Scraper - Hôtes Professionnels

Scraper pour récupérer tous les hôtes professionnels Airbnb par ville en utilisant Playwright.

## Installation

```bash
npm install
npx playwright install chromium
```

## Utilisation

### Test du flow complet

Pour tester le flow avec une annonce spécifique (comme demandé) :

```bash
npm run test
```

Cela va :
1. Ouvrir Airbnb
2. Chercher les Airbnb de Paris
3. Cliquer sur une annonce avec hôte professionnel
4. Cliquer sur le profil de l'hôte
5. Récupérer le prénom et nom de l'hôte

### Scraping d'une ville

Pour scraper tous les hôtes professionnels d'une ville :

```bash
npm run dev -- "Paris" 50
```

Ou après compilation :

```bash
npm run build
npm start -- "Paris" 50
```

Arguments :
- Premier argument : nom de la ville (défaut: "Paris")
- Deuxième argument : nombre maximum d'annonces à scraper (défaut: 50)

## Fonctionnalités

- ✅ Détection automatique des hôtes professionnels
- ✅ Récupération du prénom et nom de l'hôte
- ✅ Stockage dans un fichier JSON (`data/scraped-data.json`)
- ✅ Détection de doublons (évite de scraper les mêmes hôtes/logements)
- ✅ Gestion des erreurs et retry
- ✅ Statistiques de scraping

## Structure des données

Les données sont stockées dans `data/scraped-data.json` avec la structure suivante :

```json
{
  "hosts": [
    {
      "id": "1465645609630987770",
      "profileUrl": "https://www.airbnb.com/users/profile/...",
      "firstName": "Prénom",
      "lastName": "Nom",
      "fullName": "Prénom Nom",
      "isProfessional": true,
      "listings": [...],
      "scrapedAt": "2025-11-15T..."
    }
  ],
  "listings": [...],
  "lastUpdate": "2025-11-15T..."
}
```

## Notes

- Le scraper fonctionne en mode non-headless (navigateur visible) pour faciliter le debug
- Des pauses sont ajoutées entre les requêtes pour éviter la détection
- Les cookies sont automatiquement acceptés si nécessaire
- Le scraper fait défiler la page pour charger plus de résultats

