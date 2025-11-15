import { chromium, Browser, Page } from 'playwright';
import * as fs from 'fs';

interface XPathResult {
  xpath: string;
  count: number;
  success: boolean;
  sampleText?: string;
  sampleHref?: string;
  error?: string;
}

/**
 * Extrait l'ID de l'hôte depuis une URL
 * Exemples:
 * - "/users/profile/1528368766682838100?previous_page_name=PdpHomeMarketplace" -> "1528368766682838100"
 * - "https://www.airbnb.com/users/profile/123456" -> "123456"
 */
function extractHostId(url: string): string | null {
  const match = url.match(/\/users\/(?:profile|show)\/(\d+)/);
  return match ? match[1] : null;
}

/**
 * Script de test détaillé pour identifier les bons XPath sur Airbnb
 * Sauvegarde les résultats dans un fichier JSON
 */

async function testXPathDetailed() {
  const browser: Browser = await chromium.launch({ 
    headless: false,
    slowMo: 300,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--disable-setuid-sandbox',
    ]
  });
  
  // Créer un contexte avec des paramètres plus réalistes
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    permissions: ['geolocation'],
    geolocation: { latitude: 48.8566, longitude: 2.3522 }, // Paris
    // Accepter les cookies automatiquement
    extraHTTPHeaders: {
      'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      'DNT': '1',
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1',
    },
  });
  
  const page: Page = await context.newPage();
  
  // Masquer les indicateurs d'automatisation
  await page.addInitScript(() => {
    // @ts-ignore - Objets du navigateur disponibles dans le contexte de la page
    // Masquer webdriver
    Object.defineProperty(navigator, 'webdriver', {
      get: () => false,
    });
    
    // Ajouter des propriétés Chrome
    // @ts-ignore
    window.chrome = {
      runtime: {},
    };
    
    // Permissions
    // @ts-ignore
    const originalQuery = window.navigator.permissions.query;
    // @ts-ignore
    window.navigator.permissions.query = (parameters: any) =>
      parameters.name === 'notifications'
        // @ts-ignore
        ? Promise.resolve({ state: Notification.permission })
        : originalQuery(parameters);
    
    // Plugins
    // @ts-ignore
    Object.defineProperty(navigator, 'plugins', {
      get: () => [1, 2, 3, 4, 5],
    });
    
    // Languages
    // @ts-ignore
    Object.defineProperty(navigator, 'languages', {
      get: () => ['fr-FR', 'fr', 'en-US', 'en'],
    });
  });
  
  const results: any = {
    searchPage: {},
    listingPage: {},
    hostPage: {},
    timestamp: new Date().toISOString()
  };
  
  try {
    console.log('🔍 Test détaillé des XPath sur Airbnb...\n');

    // ===== TEST 1: PAGE DE RECHERCHE =====
    console.log('📍 Test 1: Page de recherche (Paris)');
    console.log('   Chargement de la page (cela peut prendre du temps)...');
    
    // Aller d'abord sur la page d'accueil pour établir une session
    console.log('   Établissement d\'une session...');
    await page.goto('https://www.airbnb.com', { 
      waitUntil: 'domcontentloaded',
      timeout: 60000 
    });
    await page.waitForTimeout(3000);
    
    // Simuler des interactions pour établir une session plus robuste
    console.log('   → Simulation d\'interactions utilisateur...');
    await page.evaluate(() => {
      // @ts-ignore
      window.scrollTo(0, 200);
    });
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      // @ts-ignore
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(1000);
    
    // Accepter les cookies si nécessaire
    try {
      const acceptCookiesSelectors = [
        '//button[contains(text(), "Accepter")]',
        '//button[contains(text(), "Accept")]',
        '//button[contains(text(), "J\'accepte")]',
        '//button[@id="onetrust-accept-btn-handler"]',
        '//button[contains(@class, "accept")]',
      ];
      
      for (const selector of acceptCookiesSelectors) {
        try {
          const acceptCookies = page.locator(selector).first();
          const isVisible = await acceptCookies.isVisible({ timeout: 2000 }).catch(() => false);
          if (isVisible) {
            await acceptCookies.click();
            console.log('   ✓ Cookies acceptés');
            await page.waitForTimeout(1000);
            break;
          }
        } catch (error) {
          // Continuer avec le prochain sélecteur
        }
      }
    } catch (error) {
      // Pas de popup de cookies
    }
    
    // Faire défiler un peu pour simuler une interaction humaine
    await page.evaluate(() => {
      // @ts-ignore - window est disponible dans le contexte de la page
      window.scrollTo(0, 300);
    });
    await page.waitForTimeout(1000);
    
    // Maintenant aller sur la page de recherche
    await page.goto('https://www.airbnb.com/s/Paris/homes', { 
      waitUntil: 'domcontentloaded',
      timeout: 60000 
    });
    
    console.log('   Attente du chargement complet...');
    await page.waitForTimeout(5000); // Attendre le chargement complet
    
    // Tester différents XPath pour trouver les listings
    const listingXpaths = [
      '//div[@data-testid="card-container"]',
      '//div[contains(@data-testid, "card")]',
      '//div[contains(@class, "listing")]',
      '//div[contains(@class, "card")]',
      '//a[contains(@href, "/rooms/")]',
      '//a[starts-with(@href, "/rooms/")]',
      '//div[contains(@data-testid, "listing")]',
      '//article',
      '//div[@role="article"]',
      '//div[contains(@class, "c4mnd7m")]',
      '//div[contains(@class, "_1e541ba5")]',
      '//div[contains(@class, "_gig1e7")]',
    ];

    console.log('\n📋 Test des sélecteurs pour les listings:');
    const listingResults: XPathResult[] = [];
    
    for (const xpath of listingXpaths) {
      const result: XPathResult = { xpath, count: 0, success: false };
      
      try {
        const elements = page.locator(xpath);
        // Essayer d'attendre qu'au moins un élément soit visible, sinon juste compter
        try {
          await elements.first().waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
        } catch {}
        const count = await elements.count();
        result.count = count;
        result.success = true;
        
        console.log(`   ✓ ${xpath}: ${count} éléments`);
        
        if (count > 0) {
          const firstElement = elements.first();
          result.sampleText = (await firstElement.textContent().catch(() => ''))?.substring(0, 100);
          const href = await firstElement.getAttribute('href').catch(() => null);
          result.sampleHref = href || undefined;
          
          if (result.sampleHref) {
            console.log(`      → Lien: ${result.sampleHref}`);
          }
        }
      } catch (error: any) {
        result.success = false;
        result.error = error.message;
        console.log(`   ✗ ${xpath}: Erreur - ${error.message}`);
      }
      
      listingResults.push(result);
    }
    
    results.searchPage.listings = listingResults;

    // Extraire toutes les URLs de listings trouvées
    console.log('\n🔗 Extraction des URLs des listings');
    const allListingUrls: string[] = [];
    
    for (const result of listingResults.filter(r => r.success && r.count > 0)) {
      try {
        const links = page.locator(`${result.xpath}//a[contains(@href, "/rooms/")]`);
        const count = await links.count();
        
        for (let i = 0; i < Math.min(count, 5); i++) {
          const href = await links.nth(i).getAttribute('href');
          if (href && !allListingUrls.includes(href)) {
            const fullUrl = href.startsWith('http') ? href : `https://www.airbnb.com${href}`;
            allListingUrls.push(fullUrl);
          }
        }
      } catch (error) {
        // Ignorer les erreurs
      }
    }
    
    // Alternative: chercher directement tous les liens
    try {
      const directLinks = page.locator('//a[contains(@href, "/rooms/")]');
      const directCount = await directLinks.count();
      console.log(`   → ${directCount} liens directs trouvés`);
      
      for (let i = 0; i < Math.min(directCount, 20); i++) {
        const href = await directLinks.nth(i).getAttribute('href');
        if (href) {
          // Extraire juste l'ID du listing pour éviter les doublons avec les paramètres de recherche
          const listingIdMatch = href.match(/\/rooms\/(\d+)/);
          if (listingIdMatch) {
            const listingId = listingIdMatch[1];
            const baseUrl = `https://www.airbnb.com/rooms/${listingId}`;
            if (!allListingUrls.some(url => url.includes(`/rooms/${listingId}`))) {
              allListingUrls.push(baseUrl);
            }
          }
        }
      }
    } catch (error) {
      console.log('   → Erreur lors de l\'extraction directe');
    }
    
    results.searchPage.listingUrls = allListingUrls;
    console.log(`   → Total: ${allListingUrls.length} URLs uniques trouvées`);

    // ===== TEST 2: PAGE DE LISTING =====
    if (allListingUrls.length > 0) {
      console.log('\n🏠 Test 2: Page de listing');
      const testListingUrl = allListingUrls[0];
      console.log(`   URL test: ${testListingUrl}`);
      
      await page.goto(testListingUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(3000);
      
      // Simuler des interactions sur la page de listing pour renforcer la session
      await page.evaluate(() => {
        // @ts-ignore
        window.scrollTo(0, 300);
      });
      await page.waitForTimeout(1000);
      await page.evaluate(() => {
        // @ts-ignore
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(1000);

      const listingDetailXpaths = [
        '//h1[@data-testid="listing-title"]',
        '//h1[contains(@data-testid, "title")]',
        '//h1[contains(@class, "title")]',
        '//h1',
        '//span[contains(text(), "€")]',
        '//span[contains(text(), "$")]',
        '//div[contains(@class, "price")]',
        '//div[contains(@data-testid, "price")]',
        '//a[contains(@href, "/users/show/")]',
        '//a[contains(@href, "/users/profile/")]',
        '//a[starts-with(@href, "/users/show/")]',
        '//a[starts-with(@href, "/users/profile/")]',
        '//div[contains(@class, "host")]',
        '//div[contains(@data-testid, "host")]',
      ];

      const listingDetailResults: XPathResult[] = [];
      
      console.log('\n   Test des sélecteurs pour les détails:');
      for (const xpath of listingDetailXpaths) {
        const result: XPathResult = { xpath, count: 0, success: false };
        
        try {
          const elements = page.locator(xpath);
          // Essayer d'attendre qu'au moins un élément soit visible
          try {
            await elements.first().waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
          } catch {}
          const count = await elements.count();
          result.count = count;
          result.success = count > 0;
          
          if (result.success) {
            const firstElement = elements.first();
            result.sampleText = (await firstElement.textContent().catch(() => ''))?.substring(0, 100);
            const href = await firstElement.getAttribute('href').catch(() => null);
            result.sampleHref = href || undefined;
            console.log(`   ✓ ${xpath}: ${count} éléments`);
            if (result.sampleText) console.log(`      → Texte: ${result.sampleText.substring(0, 60)}...`);
            if (result.sampleHref) console.log(`      → Lien: ${result.sampleHref}`);
          } else {
            console.log(`   ✗ ${xpath}: Aucun élément trouvé`);
          }
        } catch (error: any) {
          result.error = error.message;
          console.log(`   ✗ ${xpath}: Erreur - ${error.message}`);
        }
        
        listingDetailResults.push(result);
      }
      
      results.listingPage = listingDetailResults;

      // ===== TEST 3: PAGE HÔTE =====
      console.log('\n👤 Test 3: Page hôte');
      
      // Trouver le lien vers l'hôte
      let hostUrl = '';
      let hostId: string | null = null;
      let hostHref = '';
      for (const result of listingDetailResults) {
        if (result.sampleHref && (result.sampleHref.includes('/users/show/') || result.sampleHref.includes('/users/profile/'))) {
          hostHref = result.sampleHref;
          // Conserver l'URL complète avec tous les paramètres (notamment previous_page_name)
          hostUrl = hostHref.startsWith('http') 
            ? hostHref 
            : `https://www.airbnb.com${hostHref}`;
          hostId = extractHostId(hostHref);
          if (hostId) {
            console.log(`   → ID hôte extrait: ${hostId}`);
          }
          console.log(`   → URL hôte complète (avec paramètres): ${hostUrl}`);
          break;
        }
      }
      
      if (!hostUrl) {
        // Essayer de trouver directement avec les deux formats
        const hostLinkXpaths = [
          '//a[contains(@href, "/users/profile/")]',
          '//a[contains(@href, "/users/show/")]',
          '//a[starts-with(@href, "/users/profile/")]',
          '//a[starts-with(@href, "/users/show/")]',
          '//div[contains(@class, "host")]//a',
          '//div[contains(@data-testid, "host")]//a',
        ];
        
        for (const xpath of hostLinkXpaths) {
          try {
            const hostLink = page.locator(xpath).first();
            const isVisible = await hostLink.isVisible({ timeout: 2000 }).catch(() => false);
            if (isVisible) {
              const href = await hostLink.getAttribute('href').catch(() => null);
              if (href && (href.includes('/users/profile/') || href.includes('/users/show/'))) {
                hostHref = href;
                // Conserver l'URL complète avec tous les paramètres
                hostUrl = href.startsWith('http') ? href : `https://www.airbnb.com${href}`;
                hostId = extractHostId(href);
                console.log(`   → Lien hôte trouvé avec: ${xpath}`);
                console.log(`   → URL hôte complète (avec paramètres): ${hostUrl}`);
                break;
              }
            }
          } catch (error) {
            // Continuer avec le prochain XPath
          }
        }
        
        if (!hostUrl) {
          console.log('   → Impossible de trouver le lien hôte avec les XPath testés');
          console.log('   → Essayons de chercher dans tout le contenu de la page...');
          
          // Dernière tentative : chercher tous les liens et filtrer
          try {
            const allLinks = page.locator('//a[@href]');
            const linkCount = await allLinks.count();
            console.log(`   → ${linkCount} liens trouvés sur la page`);
            
            for (let i = 0; i < Math.min(linkCount, 50); i++) {
              const href = await allLinks.nth(i).getAttribute('href').catch(() => null);
              if (href && (href.includes('/users/profile/') || href.includes('/users/show/'))) {
                hostHref = href;
                // Conserver l'URL complète avec tous les paramètres
                hostUrl = href.startsWith('http') ? href : `https://www.airbnb.com${href}`;
                hostId = extractHostId(href);
                console.log(`   → Lien hôte trouvé: ${hostUrl}`);
                break;
              }
            }
          } catch (error) {
            console.log('   → Erreur lors de la recherche exhaustive');
          }
        }
      }
      
      if (hostUrl) {
        console.log(`   URL hôte trouvée: ${hostUrl}`);
        console.log('   → Recherche de la section "Meet your host"...');
        
        // Attendre un peu pour que la page soit complètement chargée
        await page.waitForTimeout(2000);
        
        // Faire défiler jusqu'à la section "Meet your host" et cliquer
        try {
          // Chercher la section "Meet your host" avec différents sélecteurs possibles
          const meetHostSelectors = [
            '//h2[contains(text(), "Meet your host")]',
            '//h2[contains(text(), "Rencontrez votre hôte")]',
            '//div[contains(text(), "Meet your host")]',
            '//div[contains(text(), "Rencontrez votre hôte")]',
            '//section[contains(., "Meet your host")]',
            '//section[contains(., "Rencontrez votre hôte")]',
          ];
          
          let meetHostSection = null;
          for (const selector of meetHostSelectors) {
            try {
              const element = page.locator(selector).first();
              const isVisible = await element.isVisible({ timeout: 2000 }).catch(() => false);
              if (isVisible) {
                meetHostSection = element;
                console.log(`   ✓ Section "Meet your host" trouvée avec: ${selector}`);
                break;
              }
            } catch (error) {
              // Continuer avec le prochain sélecteur
            }
          }
          
          let hostLink = null;
          
          if (meetHostSection) {
            // Faire défiler jusqu'à la section
            await meetHostSection.scrollIntoViewIfNeeded();
            await page.waitForTimeout(1000);
            
            // Chercher le lien hôte dans cette section ou sa section parente
            const parentSection = meetHostSection.locator('//ancestor::section | //ancestor::div[contains(@class, "section")]').first();
            hostLink = parentSection.locator('//a[contains(@href, "/users/profile/")]').first();
            const linkVisible = await hostLink.isVisible({ timeout: 3000 }).catch(() => false);
            
            if (!linkVisible) {
              // Essayer directement dans la section
              hostLink = meetHostSection.locator('//ancestor::*//a[contains(@href, "/users/profile/")]').first();
            }
          } else {
            // Si la section n'est pas trouvée, essayer de trouver le lien directement
            console.log('   → Section "Meet your host" non trouvée, recherche du lien hôte directement...');
            hostLink = page.locator('//a[contains(@href, "/users/profile/")]').first();
          }
          
          if (hostLink) {
            const isVisible = await hostLink.isVisible({ timeout: 3000 }).catch(() => false);
            if (isVisible) {
              console.log('   → Clic sur le lien hôte...');
              
              // Faire défiler jusqu'au lien
              await hostLink.scrollIntoViewIfNeeded();
              await page.waitForTimeout(500);
              
              // Sauvegarder l'URL actuelle pour y revenir après
              const listingUrl = page.url();
              
              // Cliquer normalement sur le lien (comme pour une annonce)
              // Le lien s'ouvrira dans le même onglet, ce qui est normal
              await hostLink.click();
              
              // Attendre la navigation vers la page hôte
              await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {
                console.log('   → Navigation déjà terminée ou en cours...');
              });
              
              await page.waitForTimeout(3000);
              
              // Vérifier si on est redirigé vers la page de connexion
              const currentUrl = page.url();
              if (currentUrl.includes('/login') || currentUrl.includes('/signup')) {
                console.log('   ⚠️  Redirection vers la page de connexion détectée');
                console.log(`   → URL actuelle: ${currentUrl}`);
                console.log('   → Retour à la page de listing et nouvelle tentative...');
                
                // Retourner à la page de listing
                await page.goBack();
                await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
                await page.waitForTimeout(2000);
                
                // Essayer de renforcer la session en interagissant avec la page
                console.log('   → Renforcement de la session...');
                await page.evaluate(() => {
                  // @ts-ignore
                  window.scrollTo(0, 500);
                });
                await page.waitForTimeout(1000);
                await page.evaluate(() => {
                  // @ts-ignore
                  window.scrollTo(0, 0);
                });
                await page.waitForTimeout(1000);
                
                // Réessayer de trouver et cliquer sur le lien hôte
                const hostLinkRetry = page.locator('//a[contains(@href, "/users/profile/")]').first();
                const isVisibleRetry = await hostLinkRetry.isVisible({ timeout: 3000 }).catch(() => false);
                
                if (isVisibleRetry) {
                  console.log('   → Nouvelle tentative de clic sur le lien hôte...');
                  await hostLinkRetry.scrollIntoViewIfNeeded();
                  await page.waitForTimeout(500);
                  await hostLinkRetry.click();
                  
                  await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
                  await page.waitForTimeout(3000);
                  
                  // Vérifier à nouveau
                  const newUrl = page.url();
                  if (newUrl.includes('/login') || newUrl.includes('/signup')) {
                    console.log('   ❌ Toujours redirigé vers la page de connexion');
                    console.log('   → Airbnb nécessite une authentification pour voir les profils hôtes');
                    throw new Error('Redirection vers la page de connexion');
                  } else {
                    console.log('   ✓ Page hôte chargée avec succès');
                  }
                } else {
                  throw new Error('Lien hôte non trouvé lors de la nouvelle tentative');
                }
              } else {
                console.log('   ✓ Page hôte chargée');
              }
              
              // Utiliser la page actuelle pour scraper les informations de l'hôte
              const hostXpaths = [
                '//h1',
                '//h2',
                '//span[contains(text(), "Superhost")]',
                '//div[contains(text(), "Superhost")]',
                '//span[contains(text(), "annonces")]',
                '//span[contains(text(), "listings")]',
                '//span[contains(text(), "properties")]',
                '//div[contains(@class, "host")]',
                '//div[contains(@data-testid, "host")]',
              ];

              const hostResults: XPathResult[] = [];
              
              console.log('\n   Test des sélecteurs pour l\'hôte:');
              for (const xpath of hostXpaths) {
                const result: XPathResult = { xpath, count: 0, success: false };
                
                try {
                  const elements = page.locator(xpath);
                    // Essayer d'attendre qu'au moins un élément soit visible
                    try {
                      await elements.first().waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
                    } catch {}
                    const count = await elements.count();
                    result.count = count;
                    result.success = count > 0;
                    
                    if (result.success) {
                      const firstElement = elements.first();
                      result.sampleText = (await firstElement.textContent().catch(() => ''))?.substring(0, 100);
                      console.log(`   ✓ ${xpath}: ${count} éléments`);
                      if (result.sampleText) console.log(`      → Texte: ${result.sampleText.substring(0, 60)}...`);
                    } else {
                      console.log(`   ✗ ${xpath}: Aucun élément trouvé`);
                    }
                  } catch (error: any) {
                    result.error = error.message;
                    console.log(`   ✗ ${xpath}: Erreur - ${error.message}`);
                  }
                  
                  hostResults.push(result);
                }
                
              results.hostPage = hostResults;
              
              // Retourner à la page de listing
              console.log('   → Retour à la page de listing...');
              await page.goBack();
              await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
              await page.waitForTimeout(2000);
            } else {
              throw new Error('Lien hôte non visible');
            }
          } else {
            throw new Error('Lien hôte non trouvé');
          }
        } catch (error) {
          console.log(`   ⚠️  Erreur lors du clic: ${error}`);
          console.log('   → Tentative de navigation directe avec l\'URL complète (incluant les paramètres)...');
          // Fallback: navigation directe avec l'URL complète incluant tous les paramètres
          if (hostUrl) {
            console.log(`   → Navigation vers: ${hostUrl}`);
            await page.goto(hostUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await page.waitForTimeout(5000);
          } else {
            throw new Error('URL hôte non disponible pour la navigation directe');
          }
          
          // Continuer avec les tests sur la page actuelle
          const hostXpaths = [
            '//h1',
            '//h2',
            '//span[contains(text(), "Superhost")]',
            '//div[contains(text(), "Superhost")]',
            '//span[contains(text(), "annonces")]',
            '//span[contains(text(), "listings")]',
            '//span[contains(text(), "properties")]',
            '//div[contains(@class, "host")]',
            '//div[contains(@data-testid, "host")]',
          ];

          const hostResults: XPathResult[] = [];
          
          console.log('\n   Test des sélecteurs pour l\'hôte:');
          for (const xpath of hostXpaths) {
            const result: XPathResult = { xpath, count: 0, success: false };
            
            try {
              const elements = page.locator(xpath);
              // Essayer d'attendre qu'au moins un élément soit visible
              try {
                await elements.first().waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
              } catch {}
              const count = await elements.count();
              result.count = count;
              result.success = count > 0;
              
              if (result.success) {
                const firstElement = elements.first();
                result.sampleText = (await firstElement.textContent().catch(() => ''))?.substring(0, 100);
                console.log(`   ✓ ${xpath}: ${count} éléments`);
                if (result.sampleText) console.log(`      → Texte: ${result.sampleText.substring(0, 60)}...`);
              } else {
                console.log(`   ✗ ${xpath}: Aucun élément trouvé`);
              }
            } catch (error: any) {
              result.error = error.message;
              console.log(`   ✗ ${xpath}: Erreur - ${error.message}`);
            }
            
            hostResults.push(result);
          }
          
          results.hostPage = hostResults;
        }
      }
    }

    // Sauvegarder les résultats
    fs.writeFileSync('xpath-test-results.json', JSON.stringify(results, null, 2));
    console.log('\n✅ Tests terminés!');
    console.log('💾 Résultats sauvegardés dans xpath-test-results.json');
    console.log('\n💡 Le navigateur reste ouvert pendant 30 secondes pour inspection...');
    
    // Vérifier que la page est toujours ouverte avant d'attendre
    try {
      if (!page.isClosed()) {
        await page.waitForTimeout(30000);
      }
    } catch (error) {
      // La page a été fermée, ignorer l'erreur
    }

  } catch (error) {
    console.error('❌ Erreur:', error);
    results.error = String(error);
    fs.writeFileSync('xpath-test-results.json', JSON.stringify(results, null, 2));
  } finally {
    await context.close();
    await browser.close();
  }
}

testXPathDetailed().catch(console.error);

