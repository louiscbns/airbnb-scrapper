# Résultats des tests XPath pour Airbnb

## ✅ XPath qui fonctionnent

### Page de recherche (listings)

#### Pour trouver les conteneurs de listings :
- `//div[@data-testid="card-container"]` → **18 éléments** (le plus précis)
- `//div[contains(@data-testid, "card")]` → **108 éléments** (trop large)
- `//div[contains(@data-testid, "listing")]` → **90 éléments**

#### Pour trouver les liens vers les listings :
- `//a[contains(@href, "/rooms/")]` → **126 éléments** ✅ **RECOMMANDÉ**
- `//a[starts-with(@href, "/rooms/")]` → **126 éléments** ✅ **RECOMMANDÉ**

**Note** : Les URLs contiennent des paramètres de recherche. Il faut extraire juste l'ID du listing avec la regex : `/\/rooms\/(\d+)/`

### Page de listing (détails)

#### Pour trouver le titre :
- `//h1` → **3 éléments** ✅ **RECOMMANDÉ**
  - Le premier h1 contient généralement le titre du listing

#### Pour trouver le prix :
- `//span[contains(text(), "€")]` → **7 éléments** ✅ **RECOMMANDÉ**
  - Plusieurs spans peuvent contenir "€", il faut filtrer pour trouver le prix principal

#### Pour trouver le lien vers l'hôte :
- `//a[contains(@href, "/users/profile/")]` → À tester ✅ **NOUVEAU FORMAT**
- `//a[contains(@href, "/users/show/")]` → Ancien format (ne fonctionne plus)

**Note** : Le format des URLs hôtes est maintenant `/users/profile/{id}` et non plus `/users/show/{id}`

### Page hôte

À compléter après les prochains tests...

## ❌ XPath qui ne fonctionnent pas

- `//div[contains(@class, "listing")]` → 0 éléments
- `//div[contains(@class, "card")]` → 0 éléments
- `//article` → 0 éléments
- `//div[@role="article"]` → 0 éléments
- `//h1[@data-testid="listing-title"]` → 0 éléments
- `//div[contains(@data-testid, "price")]` → 0 éléments
- `//div[contains(@class, "host")]` → 0 éléments

## 📝 Notes importantes

1. **Extraction des IDs de listings** : Les URLs contiennent beaucoup de paramètres de recherche. Il faut extraire uniquement l'ID avec une regex pour éviter les doublons.

2. **Format des URLs hôtes** : Airbnb utilise maintenant `/users/profile/{id}` au lieu de `/users/show/{id}`

3. **Déduplication** : Pour éviter de scraper plusieurs fois le même listing, utiliser l'ID extrait de l'URL plutôt que l'URL complète.

4. **Attente du chargement** : Airbnb charge beaucoup de contenu dynamiquement. Il faut attendre suffisamment longtemps (5+ secondes) après le chargement initial.

## 🎯 XPath recommandés pour le scraper

```typescript
// Listings sur la page de recherche
const listingLinks = '//a[contains(@href, "/rooms/")]';

// Titre du listing
const listingTitle = '//h1';

// Prix du listing
const listingPrice = '//span[contains(text(), "€")]';

// Lien vers l'hôte
const hostLink = '//a[contains(@href, "/users/profile/")]';
```

