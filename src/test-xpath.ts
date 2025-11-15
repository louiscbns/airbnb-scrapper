import { chromium, Browser, Page } from 'playwright';

/**
 * Script de test pour identifier les bons XPath sur Airbnb
 * Ce script va explorer la structure HTML et tester différents sélecteurs
 */

async function testXPath() {
  const browser: Browser = await chromium.launch({ 
    headless: false, // Garder visible pour voir ce qui se passe
    slowMo: 500 // Ralentir pour observer
  });
  
  const page: Page = await browser.newPage();
  
  try {
    console.log('🔍 Test des XPath sur Airbnb...\n');
    
    // Configuration pour éviter la détection
    await page.setExtraHTTPHeaders({
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    });

    // Test 1: Page de recherche
    console.log('📍 Test 1: Page de recherche (Paris)');
    console.log('   Chargement de la page (cela peut prendre du temps)...');
    await page.goto('https://www.airbnb.com/s/Paris/homes', { 
      waitUntil: 'domcontentloaded', // Plus permissif que networkidle
      timeout: 60000 // Augmenter le timeout
    });
    
    console.log('   Attente du chargement complet...');
    await page.waitForTimeout(5000); // Attendre le chargement complet
    
    // Tester différents XPath pour trouver les listings
    const xpathTests = [
      '//div[@data-testid="card-container"]',
      '//div[contains(@class, "listing")]',
      '//div[contains(@class, "card")]',
      '//a[contains(@href, "/rooms/")]',
      '//div[contains(@data-testid, "listing")]',
      '//div[contains(@class, "c4mnd7m")]', // Classe Airbnb courante
      '//div[contains(@class, "_1e541ba5")]',
    ];

    console.log('\n📋 Test des sélecteurs pour les listings:');
    for (const xpath of xpathTests) {
      try {
        const elements = page.locator(xpath);
        const count = await elements.count();
        console.log(`   ${xpath}`);
        console.log(`   → Trouvé: ${count} éléments`);
        
        if (count > 0) {
          // Afficher quelques informations du premier élément
          const firstElement = elements.first();
          const text = await firstElement.textContent().catch(() => '');
          const href = await firstElement.getAttribute('href').catch(() => '');
          console.log(`   → Premier élément - Texte: ${text?.substring(0, 50)}...`);
          if (href) console.log(`   → Lien: ${href}`);
        }
        console.log('');
      } catch (error) {
        console.log(`   ❌ Erreur: ${error}`);
        console.log('');
      }
    }

    // Test 2: Extraire les URLs des listings
    console.log('\n🔗 Test 2: Extraction des URLs des listings');
    const linkXpaths = [
      '//a[contains(@href, "/rooms/")]',
      '//a[starts-with(@href, "/rooms/")]',
      '//div[@data-testid="card-container"]//a[contains(@href, "/rooms/")]',
    ];

    for (const xpath of linkXpaths) {
      try {
        const links = page.locator(xpath);
        const count = await links.count();
        console.log(`   ${xpath}: ${count} liens trouvés`);
        
        if (count > 0) {
          const firstLink = links.first();
          const href = await firstLink.getAttribute('href');
          console.log(`   → Premier lien: ${href}`);
        }
      } catch (error) {
        console.log(`   ❌ Erreur: ${error}`);
      }
    }

    // Test 3: Ouvrir un listing et tester les XPath
    console.log('\n🏠 Test 3: Test sur une page de listing');
    
    // Récupérer le premier lien de listing
    const firstListingLink = page.locator('//a[contains(@href, "/rooms/")]').first();
    const listingHref = await firstListingLink.getAttribute('href');
    
    if (listingHref) {
      const fullUrl = listingHref.startsWith('http') 
        ? listingHref 
        : `https://www.airbnb.com${listingHref}`;
      
      console.log(`   Ouverture de: ${fullUrl}`);
      await page.goto(fullUrl, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(3000);

      // Tester les XPath pour les détails du listing
      const listingXpaths = [
        '//h1[@data-testid="listing-title"]',
        '//h1[contains(@class, "title")]',
        '//h1',
        '//span[contains(text(), "€")]',
        '//span[contains(text(), "$")]',
        '//div[contains(@class, "price")]',
        '//a[contains(@href, "/users/show/")]',
        '//div[contains(@class, "host")]',
      ];

      console.log('\n   Test des sélecteurs pour les détails:');
      for (const xpath of listingXpaths) {
        try {
          const element = page.locator(xpath).first();
          const isVisible = await element.isVisible({ timeout: 2000 }).catch(() => false);
          
          if (isVisible) {
            const text = await element.textContent().catch(() => '');
            const href = await element.getAttribute('href').catch(() => '');
            console.log(`   ✓ ${xpath}`);
            console.log(`     → Texte: ${text?.substring(0, 80)}`);
            if (href) console.log(`     → Lien: ${href}`);
          } else {
            console.log(`   ✗ ${xpath} (non visible)`);
          }
        } catch (error) {
          console.log(`   ✗ ${xpath} (erreur)`);
        }
      }

      // Test 4: Informations de l'hôte
      console.log('\n👤 Test 4: Informations de l\'hôte');
      const hostLink = page.locator('//a[contains(@href, "/users/show/")]').first();
      const hostHref = await hostLink.getAttribute('href').catch(() => '');
      
      if (hostHref) {
        const fullHostUrl = hostHref.startsWith('http') 
          ? hostHref 
          : `https://www.airbnb.com${hostHref}`;
        
        console.log(`   Ouverture de la page hôte: ${fullHostUrl}`);
        const hostPage = await browser.newPage();
        await hostPage.goto(fullHostUrl, { waitUntil: 'networkidle', timeout: 30000 });
        await hostPage.waitForTimeout(3000);

        const hostXpaths = [
          '//h1',
          '//span[contains(text(), "Superhost")]',
          '//span[contains(text(), "annonces")]',
          '//span[contains(text(), "listings")]',
          '//div[contains(@class, "host")]',
        ];

        console.log('\n   Test des sélecteurs pour l\'hôte:');
        for (const xpath of hostXpaths) {
          try {
            const element = hostPage.locator(xpath).first();
            const isVisible = await element.isVisible({ timeout: 2000 }).catch(() => false);
            
            if (isVisible) {
              const text = await element.textContent().catch(() => '');
              console.log(`   ✓ ${xpath}`);
              console.log(`     → Texte: ${text?.substring(0, 80)}`);
            } else {
              console.log(`   ✗ ${xpath} (non visible)`);
            }
          } catch (error) {
            console.log(`   ✗ ${xpath} (erreur)`);
          }
        }

        await hostPage.close();
      }
    }

    // Test 5: Sauvegarder le HTML pour inspection
    console.log('\n💾 Test 5: Sauvegarde du HTML pour inspection');
    const html = await page.content();
    const fs = require('fs');
    fs.writeFileSync('test-page.html', html);
    console.log('   → HTML sauvegardé dans test-page.html');

    console.log('\n✅ Tests terminés!');
    console.log('\n💡 Le navigateur reste ouvert pendant 60 secondes pour inspection.');
    console.log('   Vous pouvez inspecter manuellement la page si nécessaire.');
    console.log('   Fermeture automatique dans 60 secondes...\n');
    
    // Attendre 60 secondes avant de fermer
    await page.waitForTimeout(60000);

  } catch (error) {
    console.error('❌ Erreur:', error);
  } finally {
    await browser.close();
  }
}

testXPath().catch(console.error);

