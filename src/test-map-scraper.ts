import { AirbnbMapScraper } from './map-scraper';
import { DataStorage } from './storage';
import { getCityBoundingBox, createGrid } from './geo-utils';

/**
 * Test du scraper basé sur la carte
 * - Récupère le bounding box d'une ville
 * - Crée une grille de cellules
 * - Scrape chaque cellule via l'API ou le navigateur
 */
async function testMapScraper() {
  const storage = new DataStorage();
  const scraper = new AirbnbMapScraper(storage);

  try {
    console.log('Initialisation du navigateur...');
    await scraper.init();

    // Test avec Paris
    const city = 'Paris';
    // Niveau de zoom recommandé selon la densité de la ville :
    // - Zoom 15: ~500m-1km par cellule (petites villes)
    // - Zoom 16: ~250m-500m par cellule (villes moyennes)
    // - Zoom 17: ~125m-250m par cellule (grandes villes denses comme Paris)
    // - Zoom 18: ~60m-125m par cellule (très denses, beaucoup de cellules)
    // - Zoom 19: ~30m-60m par cellule (extrêmement granulaire, très nombreuses cellules)
    // - Zoom 20: ~15m-30m par cellule (maximum pratique, énormément de cellules)
    // - Zoom 21: ~7m-15m par cellule (limite technique, peut ne pas être supporté par Airbnb)
    // Note: Airbnb supporte généralement jusqu'à zoom 20-21, mais au-delà de 18-19,
    // le nombre de cellules devient très important et le scraping peut prendre très longtemps.
    const zoomLevel = 18; // Pour Paris, 18 est un bon compromis. 19-20 possible mais beaucoup plus long
    const useAPI = false; // false = utiliser le navigateur (plus fiable), true = intercepter l'API
    const scrapeListings = false; // (Déprécié: les détails business sont toujours scrappés automatiquement)
    
    // Afficher le bounding box
    const bbox = getCityBoundingBox(city);
    if (bbox) {
      console.log(`\n=== Bounding box de ${city} ===`);
      console.log(`  Southwest: [${bbox.southwest.lat}, ${bbox.southwest.lng}]`);
      console.log(`  Northeast: [${bbox.northeast.lat}, ${bbox.northeast.lng}]`);
      
      // Afficher la grille
      const grid = createGrid(bbox, zoomLevel, 10);
      console.log(`\n=== Grille créée ===`);
      console.log(`  Nombre de cellules: ${grid.length}`);
      console.log(`  Première cellule:`, {
        id: grid[0].id,
        southwest: grid[0].boundingBox.southwest,
        northeast: grid[0].boundingBox.northeast,
      });
      console.log(`  Dernière cellule:`, {
        id: grid[grid.length - 1].id,
        southwest: grid[grid.length - 1].boundingBox.southwest,
        northeast: grid[grid.length - 1].boundingBox.northeast,
      });
    } else {
      console.error(`Ville "${city}" non trouvée`);
      return;
    }

    // Scraper la ville
    const batchSize = 5; // Nombre de cellules à traiter en parallèle (ajuster selon vos besoins)
    console.log(`\n=== Démarrage du scraping ===`);
    console.log(`  Mode: ${useAPI ? 'API directe' : 'Navigateur'}`);
    console.log(`  Scraping automatique des informations business: Oui (toujours activé)`);
    console.log(`  Taille des batches: ${batchSize} cellules en parallèle`);
    
    await scraper.scrapeCityByMap(city, zoomLevel, useAPI, scrapeListings, batchSize);

    const stats = storage.getStats();
    console.log('\n=== Statistiques finales ===');
    console.log(JSON.stringify(stats, null, 2));

  } catch (error) {
    console.error('Erreur lors du test:', error);
  } finally {
    await scraper.close();
    console.log('\nNavigateur fermé');
  }
}

// Exécuter le test
testMapScraper().catch(console.error);

