import { AirbnbScraper } from './scraper';
import { DataStorage } from './storage';

/**
 * Flow de test pour Paris
 * - Ouvrir Airbnb
 * - Chercher les Airbnb de Paris
 * - Cliquer sur une annonce avec hôte professionnel
 * - Cliquer sur le profil de l'hôte
 * - Récupérer le prénom et nom de l'hôte
 */
async function testFlow() {
  const storage = new DataStorage();
  const scraper = new AirbnbScraper(storage);

  try {
    console.log('Initialisation du navigateur...');
    await scraper.init();

    // Test avec une URL spécifique fournie par l'utilisateur
    const testListingUrl = 'https://www.airbnb.com/rooms/788225546836450593?check_in=2025-11-15&check_out=2025-11-16&photo_id=1551779743&source_impression_id=p3_1763202892_P3ctZ0Sz64iNTwhF&previous_page_section_name=1000';
    const testHostProfileUrl = 'https://www.airbnb.com/users/profile/1465645609630987770?previous_page_name=PdpHomeMarketplace';

    console.log('\n=== Test du flow complet ===\n');

    // Option 1: Tester avec l'URL de listing fournie
    console.log('1. Scraping de l\'annonce de test...');
    const host = await scraper.scrapeListing(testListingUrl, 'Paris');

    if (host) {
      console.log('\n✓ Succès! Informations de l\'hôte:');
      console.log(`  - ID: ${host.id}`);
      console.log(`  - Prénom: ${host.firstName || 'Non trouvé'}`);
      console.log(`  - Nom: ${host.lastName || 'Non trouvé'}`);
      console.log(`  - Nom complet: ${host.fullName || 'Non trouvé'}`);
      console.log(`  - URL profil: ${host.profileUrl}`);
      console.log(`  - Professionnel: ${host.isProfessional}`);
      console.log(`  - Nombre de logements: ${host.listings.length}`);
    } else {
      console.log('\n⚠ Aucun hôte professionnel trouvé pour cette annonce');
      
      // Option 2: Tester directement le profil
      console.log('\n2. Test direct du profil hôte...');
      const hostIdMatch = testHostProfileUrl.match(/\/users\/profile\/(\d+)/);
      const hostId = hostIdMatch ? hostIdMatch[1] : '';
      
      if (hostId) {
        const directHost = await scraper.scrapeHostProfile(
          testHostProfileUrl,
          '788225546836450593',
          testListingUrl,
          'Paris',
          'Test listing'
        );
        
        if (directHost) {
          console.log('\n✓ Succès! Informations de l\'hôte:');
          console.log(`  - ID: ${directHost.id}`);
          console.log(`  - Prénom: ${directHost.firstName || 'Non trouvé'}`);
          console.log(`  - Nom: ${directHost.lastName || 'Non trouvé'}`);
          console.log(`  - Nom complet: ${directHost.fullName || 'Non trouvé'}`);
        }
      }
    }

    // Afficher les statistiques
    const stats = storage.getStats();
    console.log('\n=== Statistiques ===');
    console.log(JSON.stringify(stats, null, 2));

  } catch (error) {
    console.error('Erreur lors du test:', error);
  } finally {
    await scraper.close();
    console.log('\nNavigateur fermé');
  }
}

// Exécuter le test
testFlow().catch(console.error);

