import { AirbnbScraper } from './scraper';
import { DataStorage } from './storage';

/**
 * Scraper principal pour récupérer les hôtes professionnels Airbnb par ville
 */
async function main() {
  const args = process.argv.slice(2);
  const city = args[0] || 'Paris';
  const maxListings = args[1] ? parseInt(args[1], 10) : 50;

  const storage = new DataStorage();
  const scraper = new AirbnbScraper(storage);

  try {
    console.log('Initialisation du navigateur...');
    await scraper.init();

    await scraper.scrapeCity(city, maxListings);

    // Afficher les statistiques finales
    const stats = storage.getStats();
    console.log('\n=== Statistiques finales ===');
    console.log(JSON.stringify(stats, null, 2));

  } catch (error) {
    console.error('Erreur lors du scraping:', error);
  } finally {
    await scraper.close();
    console.log('\nScraping terminé');
  }
}

// Exécuter le scraper
main().catch(console.error);

