import { chromium, Browser, Page } from 'playwright';

/**
 * Script de test rapide pour la page hôte
 */

async function testHostPage() {
  const browser: Browser = await chromium.launch({ 
    headless: false,
    slowMo: 300
  });
  
  const page: Page = await browser.newPage();
  
  try {
    console.log('🔍 Test de la page hôte Airbnb...\n');
    
    await page.setExtraHTTPHeaders({
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    });

    // Test avec l'URL fournie
    const hostUrl = 'https://www.airbnb.com/users/profile/1465407402435653180?previous_page_name=PdpHomeMarketplace';
    console.log(`📍 Chargement de la page hôte: ${hostUrl}`);
    
    await page.goto(hostUrl, { 
      waitUntil: 'domcontentloaded',
      timeout: 60000 
    });
    
    console.log('   Attente du chargement complet...');
    await page.waitForTimeout(5000);

    // Tester différents XPath pour les informations hôte
    const hostXpaths = [
      '//h1',
      '//h2',
      '//h3',
      '//span[contains(text(), "Superhost")]',
      '//div[contains(text(), "Superhost")]',
      '//span[contains(text(), "annonces")]',
      '//span[contains(text(), "listings")]',
      '//span[contains(text(), "properties")]',
      '//span[contains(text(), "logements")]',
      '//div[contains(@class, "host")]',
      '//div[contains(@data-testid, "host")]',
      '//a[contains(@href, "/rooms/")]', // Pour trouver les listings de l'hôte
    ];

    console.log('\n📋 Test des sélecteurs pour les informations hôte:\n');
    
    for (const xpath of hostXpaths) {
      try {
        const elements = page.locator(xpath);
        // Essayer d'attendre qu'au moins un élément soit visible
        try {
          await elements.first().waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
        } catch {}
        
        const count = await elements.count();
        
        if (count > 0) {
          console.log(`   ✓ ${xpath}: ${count} éléments`);
          
          // Afficher le contenu des premiers éléments
          for (let i = 0; i < Math.min(count, 3); i++) {
            const element = elements.nth(i);
            const text = await element.textContent().catch(() => '');
            const href = await element.getAttribute('href').catch(() => null);
            
            if (text && text.trim()) {
              console.log(`      [${i + 1}] Texte: ${text.substring(0, 100).trim()}`);
            }
            if (href) {
              console.log(`      [${i + 1}] Lien: ${href}`);
            }
          }
          console.log('');
        } else {
          console.log(`   ✗ ${xpath}: Aucun élément trouvé\n`);
        }
      } catch (error: any) {
        console.log(`   ✗ ${xpath}: Erreur - ${error.message}\n`);
      }
    }

    // Chercher spécifiquement le nombre de listings
    console.log('\n🔢 Recherche du nombre de listings:\n');
    const listingCountPatterns = [
      '//span[contains(text(), "annonces")]',
      '//span[contains(text(), "listings")]',
      '//span[contains(text(), "properties")]',
      '//span[contains(text(), "logements")]',
      '//*[contains(text(), "annonce")]',
      '//*[contains(text(), "listing")]',
    ];

    for (const xpath of listingCountPatterns) {
      try {
        const elements = page.locator(xpath);
        const count = await elements.count();
        
        if (count > 0) {
          for (let i = 0; i < count; i++) {
            const text = await elements.nth(i).textContent();
            if (text) {
              const numberMatch = text.match(/(\d+)/);
              if (numberMatch) {
                console.log(`   ✓ Trouvé: "${text.trim()}" → ${numberMatch[1]} listings`);
                console.log(`      XPath: ${xpath}`);
                console.log('');
              }
            }
          }
        }
      } catch (error) {
        // Ignorer
      }
    }

    // Sauvegarder le HTML pour inspection
    const html = await page.content();
    const fs = require('fs');
    fs.writeFileSync('test-host-page.html', html);
    console.log('💾 HTML sauvegardé dans test-host-page.html');

    console.log('\n✅ Test terminé!');
    console.log('💡 Le navigateur reste ouvert pendant 30 secondes pour inspection...');
    await page.waitForTimeout(30000);

  } catch (error) {
    console.error('❌ Erreur:', error);
  } finally {
    await browser.close();
  }
}

testHostPage().catch(console.error);

