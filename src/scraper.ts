import { Page, Browser, chromium, Locator } from 'playwright';
import { Host, Listing } from './types';
import { DataStorage } from './storage';

export class AirbnbScraper {
  private browser: Browser | null = null;
  private storage: DataStorage;

  constructor(storage: DataStorage) {
    this.storage = storage;
  }

  /**
   * Initialise le navigateur
   */
  async init() {
    this.browser = await chromium.launch({
      headless: false, // Mode visible pour debug
      slowMo: 500, // Ralentir les actions pour éviter la détection
    });
  }

  /**
   * Ferme le navigateur
   */
  async close() {
    if (this.browser) {
      await this.browser.close();
    }
  }

  /**
   * Recherche les annonces Airbnb pour une ville
   */
  async searchCity(city: string): Promise<string[]> {
    if (!this.browser) {
      throw new Error('Navigateur non initialisé');
    }

    const page = await this.browser.newPage();
    const listingUrls: string[] = [];

    try {
      // Construire l'URL de recherche
      const searchUrl = `https://www.airbnb.com/s/${encodeURIComponent(city)}/homes`;
      console.log(`Recherche de logements à ${city}...`);
      console.log(`URL: ${searchUrl}`);

      // Utiliser domcontentloaded au lieu de networkidle pour éviter les timeouts
      await page.goto(searchUrl, { 
        waitUntil: 'domcontentloaded',
        timeout: 60000 // 60 secondes de timeout
      });
      
      // Attendre un peu pour que les éléments se chargent
      await page.waitForTimeout(3000);

      // Accepter les cookies si nécessaire
      try {
        const acceptButton = page.locator('button:has-text("Accepter"), button:has-text("Accept")').first();
        if (await acceptButton.isVisible({ timeout: 2000 })) {
          await acceptButton.click();
          await page.waitForTimeout(1000);
        }
      } catch (e) {
        // Pas de popup de cookies
      }

      // Scroller pour charger plus de résultats
      await this.scrollToLoadMore(page);

      // Récupérer toutes les cartes d'annonces
      // On cherche les conteneurs de cartes qui contiennent les liens
      const listingCards = await page.locator('a[href*="/rooms/"]').all();
      console.log(`Trouvé ${listingCards.length} cartes d'annonces`);

      let professionalCount = 0;
      let totalChecked = 0;

      for (const card of listingCards) {
        try {
          // Vérifier si cette carte contient un hôte professionnel
          // On cherche dans le conteneur parent qui contient toute la carte
          const isProfessional = await this.isProfessionalHostFromCard(card);
          totalChecked++;

          if (isProfessional) {
            professionalCount++;
            const href = await card.getAttribute('href');
            if (href) {
              const fullUrl = href.startsWith('http') ? href : `https://www.airbnb.com${href}`;
              // Extraire l'ID du logement de l'URL
              const match = fullUrl.match(/\/rooms\/(\d+)/);
              if (match && match[1]) {
                const listingId = match[1];
                if (!this.storage.listingExists(listingId)) {
                  listingUrls.push(fullUrl);
                }
              }
            }
          }
        } catch (e) {
          console.error('Erreur lors de la vérification de la carte:', e);
        }
      }

      console.log(`✓ ${professionalCount} hôtes professionnels trouvés sur ${totalChecked} annonces vérifiées`);

      // Dédupliquer
      return [...new Set(listingUrls)];
    } finally {
      await page.close();
    }
  }

  /**
   * Fait défiler la page pour charger plus de résultats
   */
  private async scrollToLoadMore(page: Page, maxScrolls: number = 5): Promise<void> {
    for (let i = 0; i < maxScrolls; i++) {
      await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
      });
      await page.waitForTimeout(2000);
    }
  }

  /**
   * Vérifie si une carte d'annonce contient un hôte professionnel
   */
  private async isProfessionalHostFromCard(card: Locator): Promise<boolean> {
    try {
      // Chercher des indices d'hôte professionnel dans la carte
      const professionalIndicators = [
        'Hôte professionnel',
        'Professional host',
        'Business host',
        'Hôte expérimenté',
        'Experienced host',
        'Pro host',
        'Host is a professional',
        'Business',
      ];

      // Récupérer le texte de la carte (en minuscules pour la comparaison)
      const cardText = await card.textContent();
      if (cardText) {
        const cardTextLower = cardText.toLowerCase();
        for (const indicator of professionalIndicators) {
          if (cardTextLower.includes(indicator.toLowerCase())) {
            return true;
          }
        }
      }

      // Chercher dans les éléments parents en utilisant XPath
      try {
        // Remonter jusqu'à 5 niveaux de parents
        for (let i = 1; i <= 5; i++) {
          const parentXpath = './' + '../'.repeat(i);
          const parent = card.locator(`xpath=${parentXpath}`);
          const parentText = await parent.textContent();
          if (parentText) {
            const parentTextLower = parentText.toLowerCase();
            for (const indicator of professionalIndicators) {
              if (parentTextLower.includes(indicator.toLowerCase())) {
                return true;
              }
            }
          }
        }
      } catch (e) {
        // Ignorer les erreurs XPath
      }

      // Chercher aussi dans les éléments enfants de la carte
      // Airbnb affiche souvent le badge dans un élément spécifique
      const hostBadgeSelectors = [
        ':has-text("Hôte professionnel")',
        ':has-text("Professional host")',
        ':has-text("Business host")',
        ':has-text("Business")',
        '[class*="professional"]',
        '[class*="pro-host"]',
        '[class*="business"]',
        '[data-testid*="professional"]',
        '[data-testid*="business"]',
      ];

      for (const selector of hostBadgeSelectors) {
        try {
          const badge = card.locator(selector).first();
          if (await badge.isVisible({ timeout: 500 })) {
            return true;
          }
        } catch (e) {
          // Continuer avec le prochain sélecteur
        }
      }

      // Méthode alternative : chercher dans toute la page autour de ce lien
      try {
        const page = card.page();
        const href = await card.getAttribute('href');
        if (href) {
          // Utiliser evaluate pour chercher dans le DOM autour de l'élément
          const hasBusinessHost = await page.evaluate((linkHref) => {
            const link = document.querySelector(`a[href*="${linkHref.split('?')[0]}"]`);
            if (!link) return false;
            
            // Chercher dans les parents
            let current = link.parentElement;
            for (let i = 0; i < 5 && current; i++) {
              const text = current.textContent || '';
              if (text.toLowerCase().includes('business host') || 
                  text.toLowerCase().includes('professional host') ||
                  text.toLowerCase().includes('hôte professionnel')) {
                return true;
              }
              current = current.parentElement;
            }
            
            return false;
          }, href);
          
          if (hasBusinessHost) {
            return true;
          }
        }
      } catch (e) {
        // Ignorer les erreurs
      }

      return false;
    } catch (e) {
      // En cas d'erreur, retourner false pour ne pas bloquer le processus
      return false;
    }
  }

  /**
   * Vérifie si un hôte est professionnel
   */
  async isProfessionalHost(page: Page): Promise<boolean> {
    try {
      // Chercher des indices d'hôte professionnel
      // Airbnb affiche souvent "Hôte professionnel", "Professional host" ou "Business host"
      const professionalIndicators = [
        'Hôte professionnel',
        'Professional host',
        'Business host',
        'Hôte expérimenté',
        'Experienced host',
        'Pro host',
        'Host is a professional',
        'Business',
      ];

      // Chercher dans la section hôte spécifiquement
      const hostSections = [
        '[data-testid*="host"]',
        '[class*="host"]',
        '[id*="host"]',
        'div:has-text("Hôte")',
        'div:has-text("Host")',
      ];

      for (const sectionSelector of hostSections) {
        try {
          const hostElements = await page.locator(sectionSelector).all();
          for (const hostElement of hostElements) {
            if (await hostElement.isVisible({ timeout: 1000 })) {
              const hostText = await hostElement.textContent() || '';
              for (const indicator of professionalIndicators) {
                if (hostText.includes(indicator)) {
                  return true;
                }
              }
            }
          }
        } catch (e) {
          // Continuer avec le prochain sélecteur
        }
      }

      // Chercher aussi dans tout le body (mais moins fiable)
      const pageText = await page.textContent('body') || '';
      for (const indicator of professionalIndicators) {
        if (pageText.includes(indicator)) {
          // Vérifier que ce n'est pas dans le footer ou header
          const bodyLower = pageText.toLowerCase();
          const indicatorLower = indicator.toLowerCase();
          const index = bodyLower.indexOf(indicatorLower);
          if (index > 0 && index < bodyLower.length * 0.8) {
            // Pas dans les 20% finaux (probablement pas le footer)
            return true;
          }
        }
      }

      return false;
    } catch (e) {
      console.error('Erreur lors de la vérification du statut professionnel:', e);
      return false;
    }
  }

  /**
   * Scrape une annonce et récupère les informations de l'hôte
   */
  async scrapeListing(listingUrl: string, city: string): Promise<Host | null> {
    if (!this.browser) {
      throw new Error('Navigateur non initialisé');
    }

    const page = await this.browser.newPage();

    try {
      console.log(`Scraping de l'annonce: ${listingUrl}`);
      await page.goto(listingUrl, { 
        waitUntil: 'domcontentloaded',
        timeout: 60000 
      });
      await page.waitForTimeout(2000);

      // Accepter les cookies si nécessaire
      try {
        const acceptButton = page.locator('button:has-text("Accepter"), button:has-text("Accept")').first();
        if (await acceptButton.isVisible({ timeout: 2000 })) {
          await acceptButton.click();
          await page.waitForTimeout(1000);
        }
      } catch (e) {
        // Pas de popup de cookies
      }

      // Vérifier si l'hôte est professionnel (double vérification)
      // Note: Cette annonce a déjà été filtrée dans searchCity, mais on vérifie quand même
      const isProfessional = await this.isProfessionalHost(page);
      
      if (!isProfessional) {
        // Si on ne détecte pas l'hôte professionnel sur la page, on continue quand même
        // car il a été détecté sur la carte de recherche
        console.log('Hôte professionnel non détecté sur la page (mais détecté sur la carte), continuation...');
      } else {
        console.log('Hôte professionnel confirmé sur la page!');
      }

      // Récupérer le titre de l'annonce
      let title: string | undefined;
      try {
        const titleElement = page.locator('h1').first();
        if (await titleElement.isVisible({ timeout: 2000 })) {
          title = await titleElement.textContent() || undefined;
        }
      } catch (e) {
        // Titre non trouvé
      }

      // Extraire l'ID du logement
      const listingIdMatch = listingUrl.match(/\/rooms\/(\d+)/);
      const listingId = listingIdMatch ? listingIdMatch[1] : '';

      // Chercher le lien vers le profil de l'hôte
      const hostProfileLink = page.locator('a[href*="/users/profile/"]').first();
      let hostProfileUrl: string | null = null;

      if (await hostProfileLink.isVisible({ timeout: 3000 })) {
        const href = await hostProfileLink.getAttribute('href');
        if (href) {
          hostProfileUrl = href.startsWith('http') ? href : `https://www.airbnb.com${href}`;
        }
      }

      if (!hostProfileUrl) {
        console.log('Lien vers le profil de l\'hôte non trouvé');
        return null;
      }

      // Extraire l'ID de l'hôte depuis l'URL
      const hostIdMatch = hostProfileUrl.match(/\/users\/profile\/(\d+)/);
      const hostId = hostIdMatch ? hostIdMatch[1] : '';

      if (!hostId) {
        console.log('Impossible d\'extraire l\'ID de l\'hôte');
        return null;
      }

      // Essayer de récupérer le nom de l'hôte directement depuis la page de listing
      let firstName: string | undefined;
      let lastName: string | undefined;
      let fullName: string | undefined;

      try {
        // Chercher le nom de l'hôte sur la page de listing
        const hostNameSelectors = [
          'a[href*="/users/profile/"]',
          '[data-testid*="host-name"]',
          '[class*="host-name"]',
          'div:has(a[href*="/users/profile/"])',
        ];

        const excludedWords = ['About', 'Hi', 'Hello', 'Bonjour', 'Connexion', 'Bienvenue', 'Welcome', 'Sign in', 'S\'inscrire', 'Log in', 'Sign up', 'Site Footer'];

        for (const selector of hostNameSelectors) {
          try {
            const nameElements = await page.locator(selector).all();
            for (const nameElement of nameElements) {
              if (await nameElement.isVisible({ timeout: 1000 })) {
                const text = await nameElement.textContent();
                if (text && text.trim()) {
                  let cleanedText = text.trim();
                  
                  // Retirer les mots exclus
                  for (const word of excludedWords) {
                    if (cleanedText.toLowerCase().includes(word.toLowerCase())) {
                      // Si le texte contient un mot exclu, essayer de l'extraire
                      const parts = cleanedText.split(new RegExp(`\\b${word}\\b`, 'i'));
                      cleanedText = parts.filter(p => p.trim().length > 0).join(' ').trim();
                    }
                    if (cleanedText.startsWith(word + ' ')) {
                      cleanedText = cleanedText.substring(word.length + 1).trim();
                    }
                  }
                  
                  // Vérifier que ce n'est pas un texte de navigation/connexion
                  if (cleanedText && 
                      !cleanedText.toLowerCase().includes('connexion') && 
                      !cleanedText.toLowerCase().includes('bienvenue') &&
                      !cleanedText.toLowerCase().includes('sign in') &&
                      !cleanedText.toLowerCase().includes('log in') &&
                      !cleanedText.toLowerCase().includes('sign up') &&
                      !cleanedText.toLowerCase().includes('site footer') &&
                      cleanedText.length > 2 &&
                      cleanedText.length < 100 &&
                      !/^\d+$/.test(cleanedText)) { // Pas seulement des chiffres
                    fullName = cleanedText;
                    // Essayer de séparer prénom et nom
                    const nameParts = fullName.split(/\s+/).filter(p => p.length > 0);
                    if (nameParts.length >= 2) {
                      firstName = nameParts[0];
                      lastName = nameParts.slice(1).join(' ');
                    } else if (nameParts.length === 1) {
                      firstName = nameParts[0];
                    }
                    break;
                  }
                }
              }
            }
            if (fullName) break;
          } catch (e) {
            // Continuer avec le prochain sélecteur
          }
        }
      } catch (e) {
        console.error('Erreur lors de la récupération du nom depuis la page de listing:', e);
      }

      // Si on n'a pas trouvé le nom, essayer d'ouvrir le profil (mais ça peut rediriger vers login)
      if (!fullName) {
        console.log('Nom non trouvé sur la page de listing, tentative d\'accès au profil...');
        const host = await this.scrapeHostProfile(hostProfileUrl, listingId, listingUrl, city, title);
        return host;
      }

      // Vérifier si l'hôte existe déjà
      if (this.storage.hostExists(hostId)) {
        console.log(`Hôte ${hostId} déjà scrappé, ajout du logement uniquement`);
        const existingHosts = this.storage.getAllHosts();
        const existingHost = existingHosts.find((h) => h.id === hostId);
        if (existingHost) {
          const listing: Listing = {
            id: listingId,
            url: listingUrl,
            title: title,
            city,
            scrapedAt: new Date().toISOString(),
          };
          existingHost.listings.push(listing);
          this.storage.addOrUpdateHost(existingHost);
          return existingHost;
        }
      }

      // Créer l'hôte avec les informations récupérées depuis la page de listing
      const listing: Listing = {
        id: listingId,
        url: listingUrl,
        title: title,
        city,
        scrapedAt: new Date().toISOString(),
      };

      const host: Host = {
        id: hostId,
        profileUrl: hostProfileUrl,
        firstName,
        lastName,
        fullName,
        isProfessional: true,
        listings: [listing],
        scrapedAt: new Date().toISOString(),
      };

      this.storage.addOrUpdateHost(host);
      this.storage.addListing(listing);

      console.log(`Hôte scrappé: ${fullName || hostId}`);
      return host;
    } catch (error) {
      console.error(`Erreur lors du scraping de l'annonce ${listingUrl}:`, error);
      return null;
    } finally {
      await page.close();
    }
  }

  /**
   * Scrape le profil d'un hôte
   */
  async scrapeHostProfile(
    profileUrl: string,
    listingId: string,
    listingUrl: string,
    city: string,
    listingTitle?: string
  ): Promise<Host | null> {
    if (!this.browser) {
      throw new Error('Navigateur non initialisé');
    }

    const page = await this.browser.newPage();

    try {
      console.log(`Scraping du profil hôte: ${profileUrl}`);
      await page.goto(profileUrl, { 
        waitUntil: 'domcontentloaded',
        timeout: 60000 
      });
      await page.waitForTimeout(2000);

      // Vérifier si on est redirigé vers une page de login
      const currentUrl = page.url();
      const pageTitle = await page.title();
      const pageText = await page.textContent('body') || '';
      
      if (currentUrl.includes('/login') || 
          currentUrl.includes('/signup') ||
          pageTitle.toLowerCase().includes('login') ||
          pageTitle.toLowerCase().includes('sign in') ||
          pageText.toLowerCase().includes('log in or sign up') ||
          pageText.toLowerCase().includes('connexion ou inscription')) {
        console.log('Redirection vers la page de login détectée, impossible de récupérer le profil');
        return null;
      }

      // Extraire l'ID de l'hôte depuis l'URL
      const hostIdMatch = profileUrl.match(/\/users\/profile\/(\d+)/);
      const hostId = hostIdMatch ? hostIdMatch[1] : '';

      if (!hostId) {
        console.log('Impossible d\'extraire l\'ID de l\'hôte');
        return null;
      }

      // Vérifier si l'hôte existe déjà
      if (this.storage.hostExists(hostId)) {
        console.log(`Hôte ${hostId} déjà scrappé, ajout du logement uniquement`);
        // Récupérer l'hôte existant et ajouter le nouveau logement
        const existingHosts = this.storage.getAllHosts();
        const existingHost = existingHosts.find((h) => h.id === hostId);
        if (existingHost) {
          const listing: Listing = {
            id: listingId,
            url: listingUrl,
            title: listingTitle,
            city,
            scrapedAt: new Date().toISOString(),
          };
          existingHost.listings.push(listing);
          this.storage.addOrUpdateHost(existingHost);
          return existingHost;
        }
      }

      // Récupérer le nom de l'hôte
      let firstName: string | undefined;
      let lastName: string | undefined;
      let fullName: string | undefined;

      try {
        // Mots à exclure du nom (comme "About", "Hi", etc.)
        const excludedWords = ['About', 'Hi', 'Hello', 'Bonjour', 'Connexion', 'Bienvenue', 'Welcome', 'Sign in', 'S\'inscrire', 'Log in', 'Sign up', 'Site Footer'];
        
        // Chercher le nom dans différents sélecteurs possibles
        const nameSelectors = [
          'h1[data-testid*="name"]',
          'h1',
          '[data-testid*="host-name"]',
          '[data-testid*="name"]',
          'h2[data-testid*="name"]',
          'h2',
        ];

        for (const selector of nameSelectors) {
          try {
            const nameElements = await page.locator(selector).all();
            for (const nameElement of nameElements) {
              if (await nameElement.isVisible({ timeout: 1000 })) {
                const text = await nameElement.textContent();
                if (text && text.trim()) {
                  let cleanedText = text.trim();
                  
                  // Retirer les mots exclus du début
                  for (const word of excludedWords) {
                    if (cleanedText.startsWith(word + ' ')) {
                      cleanedText = cleanedText.substring(word.length + 1).trim();
                    }
                  }
                  
                  // Vérifier que ce n'est pas un texte de navigation/connexion
                  if (cleanedText && 
                      !cleanedText.toLowerCase().includes('connexion') && 
                      !cleanedText.toLowerCase().includes('bienvenue') &&
                      !cleanedText.toLowerCase().includes('sign in') &&
                      !cleanedText.toLowerCase().includes('log in') &&
                      !cleanedText.toLowerCase().includes('sign up') &&
                      !cleanedText.toLowerCase().includes('site footer') &&
                      cleanedText.length > 2 &&
                      cleanedText.length < 100 &&
                      !/^\d+$/.test(cleanedText)) { // Pas seulement des chiffres
                    fullName = cleanedText;
                    // Essayer de séparer prénom et nom
                    const nameParts = fullName.split(/\s+/).filter(p => p.length > 0);
                    if (nameParts.length >= 2) {
                      firstName = nameParts[0];
                      lastName = nameParts.slice(1).join(' ');
                    } else if (nameParts.length === 1) {
                      firstName = nameParts[0];
                    }
                    break;
                  }
                }
              }
            }
            if (fullName) break;
          } catch (e) {
            // Continuer avec le prochain sélecteur
          }
        }
      } catch (e) {
        console.error('Erreur lors de la récupération du nom:', e);
      }

      const listing: Listing = {
        id: listingId,
        url: listingUrl,
        title: listingTitle,
        city,
        scrapedAt: new Date().toISOString(),
      };

      const host: Host = {
        id: hostId,
        profileUrl,
        firstName,
        lastName,
        fullName,
        isProfessional: true,
        listings: [listing],
        scrapedAt: new Date().toISOString(),
      };

      this.storage.addOrUpdateHost(host);
      this.storage.addListing(listing);

      console.log(`Hôte scrappé: ${fullName || hostId}`);
      return host;
    } catch (error) {
      console.error(`Erreur lors du scraping du profil ${profileUrl}:`, error);
      return null;
    } finally {
      await page.close();
    }
  }

  /**
   * Scrape tous les hôtes professionnels d'une ville
   */
  async scrapeCity(city: string, maxListings: number = 50): Promise<void> {
    console.log(`\n=== Début du scraping pour ${city} ===\n`);

    // Rechercher les annonces
    const listingUrls = await this.searchCity(city);
    console.log(`Trouvé ${listingUrls.length} nouvelles annonces à scraper`);

    const listingsToScrape = listingUrls.slice(0, maxListings);
    let scrapedCount = 0;
    let professionalHostsCount = 0;

    for (const listingUrl of listingsToScrape) {
      try {
        const host = await this.scrapeListing(listingUrl, city);
        scrapedCount++;

        if (host) {
          professionalHostsCount++;
          console.log(`✓ Hôte professionnel trouvé: ${host.fullName || host.id}`);
        }

        // Pause entre les requêtes
        await new Promise((resolve) => setTimeout(resolve, 2000));
      } catch (error) {
        console.error(`Erreur lors du scraping de ${listingUrl}:`, error);
      }
    }

    const stats = this.storage.getStats();
    console.log(`\n=== Résultats pour ${city} ===`);
    console.log(`Annonces scrappées: ${scrapedCount}`);
    console.log(`Hôtes professionnels trouvés: ${professionalHostsCount}`);
    console.log(`Total hôtes professionnels: ${stats.professionalHosts}`);
    console.log(`Total logements: ${stats.totalListings}`);
  }
}

