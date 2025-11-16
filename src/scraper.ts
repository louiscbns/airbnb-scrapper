import { Page, Browser, chromium, Locator } from 'playwright';
import { Host, Listing, BusinessInfo } from './types';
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
      args: [
        '--lang=fr-FR', // Langue française
        '--accept-lang=fr-FR,fr,en-US,en', // Langues acceptées (français en priorité)
      ],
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
    
    // Configurer la langue française pour éviter la popup de traduction
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
    });
    
    // Définir les préférences de langue dans le contexte
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'language', {
        get: () => 'fr-FR'
      });
      Object.defineProperty(navigator, 'languages', {
        get: () => ['fr-FR', 'fr', 'en-US', 'en']
      });
    });
    
    const listingUrls: string[] = [];

    try {
      // Construire l'URL de recherche avec domaine français
      const searchUrl = `https://www.airbnb.fr/s/${encodeURIComponent(city)}/homes`;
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
              // Utiliser le domaine français
              const fullUrl = href.startsWith('http') 
                ? href.replace('airbnb.com', 'airbnb.fr')
                : `https://www.airbnb.fr${href}`;
              // Extraire l'ID du logement de l'URL
              const match = fullUrl.match(/\/rooms\/(\d+)/);
              if (match && match[1]) {
                const listingId = match[1];
                if (!this.storage.listingExists(listingId)) {
                  listingUrls.push(fullUrl);
                } else {
                  console.log(`  ⚠ Annonce ${listingId} déjà scrappée, ignorée`);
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
   * Ferme la popup de traduction si elle est présente
   */
  private async closeTranslationPopup(page: Page): Promise<void> {
    try {
      // Chercher la popup de traduction par plusieurs sélecteurs possibles
      const translationSelectors = [
        'button:has-text("Translation settings")',
        'button[aria-label*="Translation"]',
        'button:has-text("Translation on")',
        '[aria-label*="Translation"]',
        'button:has-text("Change this setting")',
        // Chercher par texte contenu dans la popup
        'div:has-text("Translation on") button',
        'div:has-text("automatically translated") button',
        'div:has-text("Translation settings") button',
      ];

      for (const selector of translationSelectors) {
        try {
          const closeButton = page.locator(selector).first();
          if (await closeButton.isVisible({ timeout: 1000 })) {
            await closeButton.click();
            await page.waitForTimeout(500);
            return;
          }
        } catch (e) {
          // Continuer avec le prochain sélecteur
        }
      }

      // Méthode alternative : chercher un bouton de fermeture près du texte "Translation"
      try {
        const translationContainer = page.locator('div:has-text("Translation on"), div:has-text("automatically translated")').first();
        if (await translationContainer.isVisible({ timeout: 1000 })) {
          // Chercher un bouton de fermeture dans le conteneur ou à proximité
          const closeBtn = translationContainer.locator('button').first();
          if (await closeBtn.isVisible({ timeout: 500 })) {
            await closeBtn.click();
            await page.waitForTimeout(500);
            return;
          }
          // Essayer Escape si le bouton n'est pas cliquable
          await page.keyboard.press('Escape');
          await page.waitForTimeout(500);
        }
      } catch (e) {
        // Popup non trouvée, c'est OK
      }
    } catch (e) {
      // Ignorer les erreurs silencieusement
    }
  }

  /**
   * Récupère les informations business depuis la popup
   */
  private async scrapeBusinessInfo(page: Page): Promise<{
    businessName?: string;
    businessAddress?: string;
    businessEmail?: string;
    businessPhone?: string;
    businessRegistrationNumber?: string;
  } | null> {
    try {
      // Fermer la popup de traduction AVANT de chercher le lien business
      console.log('  ℹ️ Fermeture de la popup de traduction avant recherche du lien business...');
      await this.closeTranslationPopup(page);
      await page.waitForTimeout(500);
      // Réessayer une deuxième fois pour être sûr
      await this.closeTranslationPopup(page);
      await page.waitForTimeout(500);
      
      // Vérifier d'abord si c'est vraiment un business (exclure "offered by an individual")
      console.log('  ℹ️ Vérification si c\'est un business (exclure "offered by an individual")...');
      try {
        const individualLink = page.locator('button:has-text("offered by an individual"), a:has-text("offered by an individual"), button:has-text("This listing is offered by an individual")').first();
        if (await individualLink.isVisible({ timeout: 1000 })) {
          console.log('  ⚠️ C\'est un individu, pas un business');
          return null; // Ce n'est pas un business
        }
      } catch (e) {
        // Pas trouvé, c'est OK, on continue
      }

      // Chercher le lien "This listing is offered by a business. Learn more"
      console.log('  ℹ️ Recherche du lien "Learn more" ou "offered by a business"...');
      const businessLinkSelectors = [
        'a:has-text("This listing is offered by a business")',
        'a:has-text("offered by a business")',
        'button:has-text("This listing is offered by a business")',
        'button:has-text("offered by a business")',
        '[href*="PROFESSIONAL_HOST_DETAILS"]',
        'a:has-text("Learn more")',
        'button:has-text("Learn more")',
      ];

      let businessLink = null;
      for (const selector of businessLinkSelectors) {
        try {
          const link = page.locator(selector).first();
          if (await link.isVisible({ timeout: 2000 })) {
            businessLink = link;
            console.log(`  ✓ Lien business trouvé avec le sélecteur: ${selector}`);
            break;
          }
        } catch (e) {
          // Continuer avec le prochain sélecteur
        }
      }

      if (!businessLink) {
        console.log('  ⚠️ Aucun lien business trouvé avec les sélecteurs standards, recherche alternative...');
        // Essayer de chercher dans le texte de la page
        const pageText = await page.textContent('body') || '';
        const hasBusinessText = pageText.toLowerCase().includes('offered by a business') || 
                               pageText.toLowerCase().includes('business') ||
                               pageText.toLowerCase().includes('learn more');
        console.log(`  ℹ️ Texte de la page contient "business" ou "learn more": ${hasBusinessText}`);
        
        if (!hasBusinessText) {
          console.log('  ⚠️ Aucun texte business trouvé dans la page');
          console.log('  📝 Extrait du body (premiers 1000 caractères):', pageText.substring(0, 1000));
          return null;
        }
        
        // Chercher tous les liens "Learn more" possibles
        console.log('  ℹ️ Recherche de tous les liens "Learn more"...');
        try {
          const allLearnMoreLinks = page.locator('a:has-text("Learn more"), button:has-text("Learn more")');
          const count = await allLearnMoreLinks.count();
          console.log(`  ℹ️ ${count} lien(s) "Learn more" trouvé(s)`);
          
          for (let i = 0; i < Math.min(count, 5); i++) {
            const link = allLearnMoreLinks.nth(i);
            if (await link.isVisible({ timeout: 1000 })) {
              const linkText = await link.textContent() || '';
              const href = await link.getAttribute('href') || '';
              console.log(`  ℹ️ Lien ${i + 1}: "${linkText}" (href: ${href.substring(0, 50)})`);
              
              // Prendre le premier lien visible qui semble être lié au business
              if (linkText.toLowerCase().includes('learn more') || 
                  linkText.toLowerCase().includes('business') ||
                  href.includes('PROFESSIONAL') ||
                  href.includes('business')) {
                businessLink = link;
                console.log(`  ✓ Lien "Learn more" approprié trouvé (lien ${i + 1})`);
                break;
              }
            }
          }
          
          if (!businessLink && count > 0) {
            // Prendre le premier lien visible même s'il ne correspond pas exactement
            const firstLink = allLearnMoreLinks.first();
            if (await firstLink.isVisible({ timeout: 1000 })) {
              businessLink = firstLink;
              console.log('  ✓ Utilisation du premier lien "Learn more" trouvé');
            }
          }
          
          if (!businessLink) {
            console.log('  ⚠️ Aucun lien "Learn more" visible trouvé');
            return null;
          }
        } catch (e) {
          console.log('  ⚠️ Erreur lors de la recherche du lien "Learn more":', e);
          return null;
        }
      }

      // Fermer à nouveau la popup de traduction juste avant de cliquer (elle peut réapparaître)
      await this.closeTranslationPopup(page);
      await page.waitForTimeout(300);
      
      // Scroller vers le lien et cliquer
      console.log('  ℹ️ Scrolling vers le lien et clic...');
      await businessLink.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1000);
      
      // Fermer la popup une dernière fois avant le clic
      await this.closeTranslationPopup(page);
      await page.waitForTimeout(300);
      
      // Essayer de cliquer avec force si nécessaire
      try {
        await businessLink.click({ timeout: 5000 });
        console.log('  ✓ Clic réussi sur le lien business');
      } catch (e) {
        console.log('  ⚠️ Clic normal échoué, tentative avec force...');
        // Fermer la popup avant de réessayer
        await this.closeTranslationPopup(page);
        await page.waitForTimeout(300);
        // Si le clic normal échoue, essayer avec force
        try {
          await businessLink.click({ force: true, timeout: 5000 });
          console.log('  ✓ Clic forcé réussi');
        } catch (e2) {
          console.log('  ❌ Échec du clic même avec force:', e2);
          // Dernière tentative : fermer toutes les popups et réessayer
          await this.closeTranslationPopup(page);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(500);
          try {
            await businessLink.click({ force: true, timeout: 5000 });
            console.log('  ✓ Clic réussi après fermeture des popups');
          } catch (e3) {
            console.log('  ❌ Échec définitif du clic');
            return null;
          }
        }
      }
      console.log('  ℹ️ Attente de l\'ouverture de la popup...');
      await page.waitForTimeout(2000); // Attendre que la popup s'ouvre
      
      // Fermer la popup de traduction si elle réapparaît après le clic
      await this.closeTranslationPopup(page);
      await page.waitForTimeout(500);

      // Chercher la popup/modal
      const modalSelectors = [
        '[role="dialog"]',
        '[data-testid*="modal"]',
        '[class*="modal"]',
        '[class*="popup"]',
        '[id*="modal"]',
      ];

      let modal = null;
      for (const selector of modalSelectors) {
        try {
          const m = page.locator(selector).first();
          if (await m.isVisible({ timeout: 2000 })) {
            modal = m;
            break;
          }
        } catch (e) {
          // Continuer
        }
      }

      if (!modal) {
        // Essayer de trouver le contenu directement dans le body
        const pageText = await page.textContent('body') || '';
        if (pageText.includes('Business name:') || pageText.includes('Business registration number:') || 
            pageText.includes('Address:') || pageText.includes('Email:') || pageText.includes('Phone:')) {
          // La popup est ouverte, récupérer les infos depuis le body
          console.log('  ℹ️ Popup non trouvée mais informations détectées dans le body, extraction...');
          return this.extractBusinessInfoFromText(pageText);
        }
        console.log('  ⚠️ Modal/popup non trouvée et aucune information business détectée dans le body');
        return null;
      }

      // Récupérer le texte de la popup
      const modalText = await modal.textContent();
      if (!modalText) {
        console.log('  ⚠️ Modal trouvée mais texte vide');
        return null;
      }

      console.log('  ℹ️ Texte de la popup récupéré, extraction des informations...');
      // Extraire les informations
      const businessInfo = this.extractBusinessInfoFromText(modalText);
      
      // Log pour déboguer
      if (businessInfo.businessName || businessInfo.businessAddress || businessInfo.businessEmail || 
          businessInfo.businessPhone || businessInfo.businessRegistrationNumber) {
        console.log('  ✓ Informations extraites avec succès');
      } else {
        console.log('  ⚠️ Aucune information extraite du texte de la popup');
        console.log('  📝 Extrait du texte (premiers 500 caractères):', modalText.substring(0, 500));
      }

      // Fermer la popup (cliquer sur le bouton de fermeture ou en dehors)
      try {
        const closeButton = page.locator('button[aria-label*="Close"], button[aria-label*="Fermer"], [class*="close"]').first();
        if (await closeButton.isVisible({ timeout: 1000 })) {
          await closeButton.click();
        } else {
          // Essayer d'appuyer sur Escape
          await page.keyboard.press('Escape');
        }
        await page.waitForTimeout(500);
      } catch (e) {
        // Ignorer les erreurs de fermeture
      }

      return businessInfo;
    } catch (e) {
      console.error('Erreur lors du scraping des informations business:', e);
      return null;
    }
  }

  /**
   * Extrait les informations business depuis un texte
   */
  private extractBusinessInfoFromText(text: string): {
    businessName?: string;
    businessAddress?: string;
    businessEmail?: string;
    businessPhone?: string;
    businessRegistrationNumber?: string;
  } {
    const result: {
      businessName?: string;
      businessAddress?: string;
      businessEmail?: string;
      businessPhone?: string;
      businessRegistrationNumber?: string;
    } = {};

    // Normaliser le texte : remplacer les labels collés par des séparateurs
    // Ex: "CogethersAddress:" -> "Cogethers\nAddress:"
    let normalizedText = text
      .replace(/([a-zA-Z0-9\s,\.\-]+)(Address:)/gi, '$1\n$2')
      .replace(/([a-zA-Z0-9\s,\.\-]+)(Email:)/gi, '$1\n$2')
      .replace(/([a-zA-Z0-9\s,\.\-]+)(Phone:)/gi, '$1\n$2')
      .replace(/([a-zA-Z0-9\s,\.\-]+)(Business registration number:)/gi, '$1\n$2')
      .replace(/([a-zA-Z0-9\s,\.\-]+)(To help)/gi, '$1\n$2');

    // Extraire Business name - chercher jusqu'à "Address:" (peut être collé ou séparé)
    const businessNameMatch = normalizedText.match(/Business name:\s*([^\n]+?)(?:\n|Address:|Email:|Phone:|Business registration|To help)/i);
    if (businessNameMatch && businessNameMatch[1]) {
      result.businessName = businessNameMatch[1].trim();
    } else {
      // Fallback : chercher sans le label si le texte commence directement par le nom
      const directNameMatch = text.match(/^([A-Z][a-zA-Z0-9\s,\.\-]+?)(?:Address:|Email:|Phone:|Business registration)/i);
      if (directNameMatch && directNameMatch[1] && !directNameMatch[1].toLowerCase().includes('business name')) {
        result.businessName = directNameMatch[1].trim();
      }
    }

    // Extraire Address - chercher entre "Address:" et "Email:" ou "Phone:"
    const addressMatch = normalizedText.match(/Address:\s*([^\n]+?)(?:\n|Email:|Phone:|Business registration|To help)/i);
    if (addressMatch && addressMatch[1]) {
      result.businessAddress = addressMatch[1].trim();
    } else {
      // Fallback : chercher le pattern collé "Address:..."
      const addressColledMatch = text.match(/Address:([^E]+?)(?:Email:|Phone:|Business registration)/i);
      if (addressColledMatch && addressColledMatch[1]) {
        result.businessAddress = addressColledMatch[1].trim();
      }
    }

    // Extraire Email - regex précise pour capturer uniquement l'email
    const emailMatch = normalizedText.match(/Email:\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:\n|Phone:|Business registration|To help)/i);
    if (emailMatch && emailMatch[1]) {
      result.businessEmail = emailMatch[1].trim();
    } else {
      // Fallback : chercher l'email même s'il est collé avec "Phone:"
      const emailColledMatch = text.match(/Email:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:Phone:|Business registration)/i);
      if (emailColledMatch && emailColledMatch[1]) {
        result.businessEmail = emailColledMatch[1].trim();
      }
    }

    // Extraire Phone - chercher jusqu'à "Business registration" ou "To help"
    const phoneMatch = normalizedText.match(/Phone:\s*([^\n]+?)(?:\n|Business registration|To help)/i);
    if (phoneMatch && phoneMatch[1]) {
      // Nettoyer le numéro de téléphone (enlever tout ce qui n'est pas un caractère de téléphone valide)
      const cleanedPhone = phoneMatch[1].trim().replace(/[^\d\+\s\-\(\)]/g, '').trim();
      if (cleanedPhone) {
        result.businessPhone = cleanedPhone;
      }
    } else {
      // Fallback : chercher le pattern collé "Phone:..."
      const phoneColledMatch = text.match(/Phone:([+\d\s\-\(\)]+?)(?:Business registration|To help)/i);
      if (phoneColledMatch && phoneColledMatch[1]) {
        const cleanedPhone = phoneColledMatch[1].trim().replace(/[^\d\+\s\-\(\)]/g, '').trim();
        if (cleanedPhone) {
          result.businessPhone = cleanedPhone;
        }
      }
    }

    // Extraire Business registration number - chercher jusqu'à "To help" ou fin
    const registrationMatch = normalizedText.match(/Business registration number:\s*([^\n]+?)(?:\n|To help|$)/i);
    if (registrationMatch && registrationMatch[1]) {
      // Nettoyer le numéro d'enregistrement (garder uniquement chiffres et lettres)
      const cleanedReg = registrationMatch[1].trim().replace(/[^\d\w]/g, '').trim();
      if (cleanedReg) {
        result.businessRegistrationNumber = cleanedReg;
      }
    } else {
      // Fallback : chercher le pattern collé "Business registration number:..."
      const regColledMatch = text.match(/Business registration number:([\d\w]+?)(?:To help|$)/i);
      if (regColledMatch && regColledMatch[1]) {
        result.businessRegistrationNumber = regColledMatch[1].trim();
      }
    }

    return result;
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
    
    // Configurer la langue française pour éviter la popup de traduction
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
    });
    
    // Définir les préférences de langue dans le contexte
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'language', {
        get: () => 'fr-FR'
      });
      Object.defineProperty(navigator, 'languages', {
        get: () => ['fr-FR', 'fr', 'en-US', 'en']
      });
    });

    try {
      // Convertir l'URL en domaine français si nécessaire
      let urlWithFrenchDomain = listingUrl;
      if (listingUrl.includes('airbnb.com')) {
        urlWithFrenchDomain = listingUrl.replace('airbnb.com', 'airbnb.fr');
      }
      
      console.log(`Scraping de l'annonce: ${urlWithFrenchDomain}`);
      await page.goto(urlWithFrenchDomain, { 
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

      // Fermer la popup de traduction si présente
      await this.closeTranslationPopup(page);

      // Vérifier si l'hôte est professionnel - OBLIGATOIRE pour continuer
      const isProfessional = await this.isProfessionalHost(page);
      
      if (!isProfessional) {
        console.log('⚠ Hôte non professionnel détecté - annonce ignorée');
        return null; // Ne pas traiter les hôtes non professionnels
      }
      
      console.log('✓ Hôte professionnel confirmé - récupération des informations business...');

      // Récupérer les informations business depuis la popup
      let businessName: string | undefined;
      let businessAddress: string | undefined;
      let businessEmail: string | undefined;
      let businessPhone: string | undefined;
      let businessRegistrationNumber: string | undefined;

      try {
        const businessInfo = await this.scrapeBusinessInfo(page);
        if (businessInfo) {
          businessName = businessInfo.businessName;
          businessAddress = businessInfo.businessAddress;
          businessEmail = businessInfo.businessEmail;
          businessPhone = businessInfo.businessPhone;
          businessRegistrationNumber = businessInfo.businessRegistrationNumber;
          console.log(`✓ Informations business récupérées:`);
          if (businessName) console.log(`  - Business name: ${businessName}`);
          if (businessAddress) console.log(`  - Address: ${businessAddress}`);
          if (businessEmail) console.log(`  - Email: ${businessEmail}`);
          if (businessPhone) console.log(`  - Phone: ${businessPhone}`);
          if (businessRegistrationNumber) console.log(`  - Registration: ${businessRegistrationNumber}`);
          if (!businessName && !businessAddress && !businessEmail && !businessPhone && !businessRegistrationNumber) {
            console.log(`  ⚠ Aucune information business trouvée dans la popup`);
          }
        } else {
          console.log(`⚠ Impossible de récupérer les informations business (popup non trouvée ou erreur)`);
        }
      } catch (e) {
        console.error('❌ Erreur lors de la récupération des informations business:', e);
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
          // Utiliser le domaine français
          if (href.startsWith('http')) {
            hostProfileUrl = href.replace('airbnb.com', 'airbnb.fr');
          } else {
            hostProfileUrl = `https://www.airbnb.fr${href}`;
          }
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

      // Récupérer le nom de l'hôte depuis le lien du profil sur la page de listing
      // On n'a pas besoin de cliquer sur le profil car on récupère les infos via la popup business
      let firstName: string | undefined;
      let lastName: string | undefined;
      let fullName: string | undefined;
      
      // S'assurer que previous_page_name=PdpHomeMarketplace est présent dans l'URL du profil
      if (hostProfileUrl && !hostProfileUrl.includes('previous_page_name=')) {
        const separator = hostProfileUrl.includes('?') ? '&' : '?';
        hostProfileUrl = `${hostProfileUrl}${separator}previous_page_name=PdpHomeMarketplace`;
      }
      
      // Récupérer le nom depuis le lien du profil (qui contient souvent le nom dans aria-label ou text)
      try {
        const linkText = await hostProfileLink.textContent();
        const ariaLabel = await hostProfileLink.getAttribute('aria-label');
        const possibleName = linkText || ariaLabel;
        
        if (possibleName && possibleName.trim()) {
          const excludedWords = [
            'About', 'Hi', 'Hello', 'Bonjour', 'Connexion', 'Bienvenue', 'Welcome', 
            'Sign in', 'S\'inscrire', 'Log in', 'Sign up', 'Site Footer',
            'Go to Host full profile', 'Show other reviews', 'View profile',
            'See all reviews', 'Read more', 'Learn more', 'Translation'
          ];
          let cleanedText = possibleName.trim();
          
          for (const word of excludedWords) {
            if (cleanedText.toLowerCase().includes(word.toLowerCase())) {
              const parts = cleanedText.split(new RegExp(`\\b${word}\\b`, 'i'));
              cleanedText = parts.filter(p => p.trim().length > 0).join(' ').trim();
            }
            if (cleanedText.startsWith(word + ' ')) {
              cleanedText = cleanedText.substring(word.length + 1).trim();
            }
          }
          
          if (cleanedText && 
              !excludedWords.some(word => cleanedText.toLowerCase().includes(word.toLowerCase())) &&
              !cleanedText.toLowerCase().includes('go to') &&
              !cleanedText.toLowerCase().includes('show other') &&
              !cleanedText.toLowerCase().includes('view profile') &&
              !cleanedText.toLowerCase().includes('see all') &&
              !cleanedText.toLowerCase().includes('read more') &&
              !cleanedText.toLowerCase().includes('learn more') &&
              !cleanedText.toLowerCase().includes('connexion') && 
              !cleanedText.toLowerCase().includes('bienvenue') &&
              !cleanedText.toLowerCase().includes('sign in') &&
              !cleanedText.toLowerCase().includes('log in') &&
              !cleanedText.toLowerCase().includes('sign up') &&
              !cleanedText.toLowerCase().includes('site footer') &&
              cleanedText.length > 2 &&
              cleanedText.length < 50 && // Réduire la limite
              !/^\d+$/.test(cleanedText)) {
            fullName = cleanedText;
            const nameParts = fullName.split(/\s+/).filter(p => p.length > 0);
            if (nameParts.length >= 2) {
              firstName = nameParts[0];
              lastName = nameParts.slice(1).join(' ');
            } else if (nameParts.length === 1) {
              firstName = nameParts[0];
            }
          }
        }
      } catch (e) {
        console.error('Erreur lors de la récupération du nom depuis le lien:', e);
      }

      // Si on n'a pas trouvé le nom, on peut quand même continuer avec les infos business
      if (!fullName) {
        console.log('⚠ Nom de l\'hôte non trouvé depuis le lien, utilisation de l\'ID uniquement');
      }

      // Créer l'information business simplifiée (même si les infos sont vides, on sauvegarde les IDs)
      const businessInfo: BusinessInfo = {
        listingId: listingId,
        hostId: hostId,
        businessName: businessName || undefined,
        businessAddress: businessAddress || undefined,
        businessEmail: businessEmail || undefined,
        businessPhone: businessPhone || undefined,
        businessRegistrationNumber: businessRegistrationNumber || undefined,
        scrapedAt: new Date().toISOString(),
      };

      // Sauvegarder l'information business (même si certaines infos sont manquantes)
      this.storage.addOrUpdateBusinessInfo(businessInfo);

      // Afficher les données scrappées
      console.log(`\n✓ Informations business récupérées:`);
      console.log(`  - ID Annonce: ${listingId}`);
      console.log(`  - ID Profil: ${hostId}`);
      if (businessName) console.log(`  - Business name: ${businessName}`);
      if (businessAddress) console.log(`  - Address: ${businessAddress}`);
      if (businessEmail) console.log(`  - Email: ${businessEmail}`);
      if (businessPhone) console.log(`  - Phone: ${businessPhone}`);
      if (businessRegistrationNumber) console.log(`  - Business registration number: ${businessRegistrationNumber}`);
      console.log('');

      // Retourner un objet Host minimal pour compatibilité (mais les données sont dans businessInfo)
      const host: Host = {
        id: hostId,
        profileUrl: hostProfileUrl,
        firstName,
        lastName,
        fullName,
        isProfessional: true,
        businessName,
        businessAddress,
        businessEmail,
        businessPhone,
        businessRegistrationNumber,
        listings: [{
          id: listingId,
          url: listingUrl,
          title: title,
          city,
          scrapedAt: new Date().toISOString(),
        }],
        scrapedAt: new Date().toISOString(),
      };
      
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
    
    // Configurer la langue française pour éviter la popup de traduction
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
    });
    
    // Définir les préférences de langue dans le contexte
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'language', {
        get: () => 'fr-FR'
      });
      Object.defineProperty(navigator, 'languages', {
        get: () => ['fr-FR', 'fr', 'en-US', 'en']
      });
    });

    try {
      // Convertir l'URL en domaine français si nécessaire
      let urlWithFrenchDomain = profileUrl;
      if (profileUrl.includes('airbnb.com')) {
        urlWithFrenchDomain = profileUrl.replace('airbnb.com', 'airbnb.fr');
      }
      
      console.log(`Scraping du profil hôte: ${urlWithFrenchDomain}`);
      await page.goto(urlWithFrenchDomain, { 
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
                      !excludedWords.some(word => cleanedText.toLowerCase().includes(word.toLowerCase())) &&
                      !cleanedText.toLowerCase().includes('go to') &&
                      !cleanedText.toLowerCase().includes('show other') &&
                      !cleanedText.toLowerCase().includes('view profile') &&
                      !cleanedText.toLowerCase().includes('see all') &&
                      !cleanedText.toLowerCase().includes('read more') &&
                      !cleanedText.toLowerCase().includes('learn more') &&
                      !cleanedText.toLowerCase().includes('connexion') && 
                      !cleanedText.toLowerCase().includes('bienvenue') &&
                      !cleanedText.toLowerCase().includes('sign in') &&
                      !cleanedText.toLowerCase().includes('log in') &&
                      !cleanedText.toLowerCase().includes('sign up') &&
                      !cleanedText.toLowerCase().includes('site footer') &&
                      cleanedText.length > 2 &&
                      cleanedText.length < 50 && // Réduire la limite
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

      // Afficher les données scrappées
      console.log(`\n✓ Hôte scrappé avec succès (depuis profil):`);
      console.log(`  - ID: ${hostId}`);
      console.log(`  - Nom: ${fullName || 'Non trouvé'}`);
      if (firstName) console.log(`  - Prénom: ${firstName}`);
      if (lastName) console.log(`  - Nom de famille: ${lastName}`);
      console.log(`  - URL profil: ${profileUrl}`);
      console.log(`  - Logement: ${listingTitle || listingId}`);
      console.log('');
      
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
    console.log(`\nTrouvé ${listingUrls.length} nouvelles annonces à scraper`);
    
    if (listingUrls.length === 0) {
      console.log('⚠ Toutes les annonces trouvées ont déjà été scrappées.');
      console.log('💡 Pour re-scraper, supprimez le fichier data/scraped-data.json ou modifiez le code pour forcer le re-scraping.\n');
    }

    const listingsToScrape = listingUrls.slice(0, maxListings);
    let scrapedCount = 0;
    let professionalHostsCount = 0;

    for (const listingUrl of listingsToScrape) {
      try {
        console.log(`\n[${scrapedCount + 1}/${listingsToScrape.length}] Scraping de: ${listingUrl}`);
        const host = await this.scrapeListing(listingUrl, city);
        scrapedCount++;

        if (host) {
          professionalHostsCount++;
          // Les détails sont déjà affichés dans scrapeListing
        } else {
          console.log(`  ⚠ Aucun hôte récupéré pour cette annonce`);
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

