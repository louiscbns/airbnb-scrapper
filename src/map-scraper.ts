import { Page, Browser, chromium } from 'playwright';
import { DataStorage } from './storage';
import { BoundingBox, GridCell, getCityBoundingBox, createGrid, formatBoundingBoxForAPI } from './geo-utils';
import { Host, Listing } from './types';
import { AirbnbScraper } from './scraper';
import { MapProgressTracker } from './map-progress';

export class AirbnbMapScraper {
  private browser: Browser | null = null;
  private storage: DataStorage;
  private listingScraper: AirbnbScraper;
  private progressTracker: MapProgressTracker;

  constructor(storage: DataStorage) {
    this.storage = storage;
    this.listingScraper = new AirbnbScraper(storage);
    this.progressTracker = new MapProgressTracker();
  }

  async init() {
    this.browser = await chromium.launch({
      headless: false,
      slowMo: 500,
      args: [
        '--lang=fr-FR', // Langue française
        '--accept-lang=fr-FR,fr,en-US,en', // Langues acceptées (français en priorité)
      ],
    });
    await this.listingScraper.init();
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
    }
    await this.listingScraper.close();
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
   * Intercepte les requêtes MapViewportInfoQuery et extrait les listings
   */
  private async interceptMapViewportQuery(
    page: Page
  ): Promise<string[]> {
    return new Promise((resolve) => {
      const listingIds: string[] = [];
      let isResolved = false;
      let debugShown = false;

      const responseHandler = async (response: any) => {
        const url = response.url();
        if (url.includes('MapViewportInfoQuery') && !isResolved) {
          try {
            const data = await response.json();
            
            // Debug: afficher un aperçu de la structure (première fois seulement)
            if (!debugShown) {
              debugShown = true;
              console.log('  Structure de la réponse API (aperçu):', JSON.stringify(data).substring(0, 500));
            }

            // Extraire les IDs des listings depuis la réponse
            const findListingIds = (obj: any, ids: string[]): void => {
              if (!obj || typeof obj !== 'object') return;
              
              for (const key in obj) {
                if (key === 'id' && typeof obj[key] === 'string' && obj[key].match(/^\d+$/)) {
                  ids.push(obj[key]);
                } else if (key === 'listingId' && typeof obj[key] === 'string') {
                  ids.push(obj[key]);
                } else if (key === 'listing' && obj[key]?.id) {
                  ids.push(String(obj[key].id));
                } else if (typeof obj[key] === 'object') {
                  findListingIds(obj[key], ids);
                }
              }
            };

            findListingIds(data, listingIds);
            
            // Résoudre après un court délai pour laisser le temps à toutes les réponses d'arriver
            if (!isResolved) {
              setTimeout(() => {
                if (!isResolved) {
                  isResolved = true;
                  page.off('response', responseHandler);
                  const uniqueIds = [...new Set(listingIds)];
                  resolve(uniqueIds.map(id => `https://www.airbnb.fr/rooms/${id}`));
                }
              }, 1000);
            }
          } catch (e) {
            // Ignorer les erreurs de parsing
          }
        }
      };

      // Mettre en place l'intercepteur AVANT de déplacer la carte
      page.on('response', responseHandler);

      // Timeout de sécurité
      setTimeout(() => {
        if (!isResolved) {
          isResolved = true;
          page.off('response', responseHandler);
          const uniqueIds = [...new Set(listingIds)];
          resolve(uniqueIds.map(id => `https://www.airbnb.fr/rooms/${id}`));
        }
      }, 8000); // Timeout de 8 secondes
    });
  }

  /**
   * Scrape une cellule de la grille en interceptant les requêtes réseau
   */
  private async scrapeGridCellAPI(
    page: Page,
    cell: GridCell,
    city: string
  ): Promise<string[]> {
    console.log(`\nScraping cellule ${cell.id} (interception réseau)...`);
    console.log(`  BoundingBox: [${cell.boundingBox.southwest.lat.toFixed(6)}, ${cell.boundingBox.southwest.lng.toFixed(6)}] -> [${cell.boundingBox.northeast.lat.toFixed(6)}, ${cell.boundingBox.northeast.lng.toFixed(6)}]`);

    // Déplacer la carte pour déclencher la requête automatique
    const centerLat = (cell.boundingBox.southwest.lat + cell.boundingBox.northeast.lat) / 2;
    const centerLng = (cell.boundingBox.southwest.lng + cell.boundingBox.northeast.lng) / 2;
    
    // Mettre en place l'intercepteur AVANT de déplacer la carte
    const interceptPromise = this.interceptMapViewportQuery(page);

    // Attendre un peu pour que l'intercepteur soit en place
    await page.waitForTimeout(500);

    // Essayer de déplacer la carte via JavaScript pour déclencher la requête
    await page.evaluate(({ lat, lng, zoom }: { lat: number; lng: number; zoom: number }) => {
      // Chercher les éléments de la carte Airbnb
      const mapContainer = document.querySelector('[data-testid="map-container"]') || 
                          document.querySelector('[class*="map"]') ||
                          document.querySelector('div[style*="position"]');
      
      // Essayer de déclencher un événement de déplacement de carte
      // Airbnb utilise probablement une bibliothèque de carte (Leaflet, Mapbox, etc.)
      if ((window as any).L && (window as any).L.map) {
        // Leaflet
        const maps = (window as any).L.map;
        if (maps.length > 0) {
          maps[0].setView([lat, lng], zoom);
        }
      } else if ((window as any).mapboxgl) {
        // Mapbox GL
        const maps = document.querySelectorAll('.mapboxgl-map');
        maps.forEach((mapEl: any) => {
          if (mapEl._mapboxgl) {
            mapEl._mapboxgl.flyTo({ center: [lng, lat], zoom: zoom });
          }
        });
      }
      
      // Essayer de déclencher un événement de mouvement de souris sur la carte
      if (mapContainer) {
        const event = new MouseEvent('mousemove', {
          bubbles: true,
          cancelable: true,
          view: window
        });
        mapContainer.dispatchEvent(event);
      }
    }, { lat: centerLat, lng: centerLng, zoom: cell.zoomLevel });

    // Attendre que l'interception soit terminée
    const listingUrls = await interceptPromise;

    // Filtrer les listings déjà scrappés
    const newListings = listingUrls.filter(url => {
      const match = url.match(/\/rooms\/(\d+)/);
      if (match && match[1]) {
        return !this.storage.listingExists(match[1]);
      }
      return true;
    });

    console.log(`  ✓ ${newListings.length} nouvelles annonces trouvées (${listingUrls.length} au total)`);
    
    return newListings;
  }

  /**
   * Déplace la carte vers une position spécifique en utilisant les interactions utilisateur
   */
  private async moveMapToPosition(
    page: Page,
    boundingBox: BoundingBox,
    zoomLevel: number
  ): Promise<void> {
    // Calculer le centre de la cellule
    const centerLat = (boundingBox.southwest.lat + boundingBox.northeast.lat) / 2;
    const centerLng = (boundingBox.southwest.lng + boundingBox.northeast.lng) / 2;
    
    console.log(`  Déplacement de la carte vers [${centerLat.toFixed(6)}, ${centerLng.toFixed(6)}] avec zoom ${zoomLevel.toFixed(1)}`);

    // Méthode 1: Utiliser l'URL avec paramètres de carte (la plus fiable)
    const currentUrl = page.url();
    const baseUrl = currentUrl.split('?')[0];
    
    // Utiliser le bounding box réel de la cellule
    const latDiff = (boundingBox.northeast.lat - boundingBox.southwest.lat) / 2;
    const lngDiff = (boundingBox.northeast.lng - boundingBox.southwest.lng) / 2;
    
    // Construire l'URL avec les paramètres de carte
    // Utiliser directement les coordonnées du bounding box pour plus de précision
    const urlParams = new URLSearchParams();
    urlParams.set('map_toggle', 'true');
    urlParams.set('ne_lat', String(boundingBox.northeast.lat));
    urlParams.set('ne_lng', String(boundingBox.northeast.lng));
    urlParams.set('sw_lat', String(boundingBox.southwest.lat));
    urlParams.set('sw_lng', String(boundingBox.southwest.lng));
    urlParams.set('zoom', String(Math.round(zoomLevel)));
    
    // Conserver les autres paramètres de l'URL actuelle
    const currentParams = new URLSearchParams(currentUrl.split('?')[1] || '');
    currentParams.forEach((value, key) => {
      if (!['ne_lat', 'ne_lng', 'sw_lat', 'sw_lng', 'zoom', 'map_toggle'].includes(key)) {
        urlParams.set(key, value);
      }
    });
    
    const urlWithMap = `${baseUrl}?${urlParams.toString()}`;
    
    try {
      await page.goto(urlWithMap, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(3000); // Attendre que la carte se charge
      return;
    } catch (e) {
      console.log('  Impossible de modifier l\'URL, tentative via JavaScript...');
      // Continuer avec les autres méthodes
    }

    // Méthode 2: Utiliser JavaScript pour manipuler la carte directement
    const moved = await page.evaluate(({ lat, lng, zoom }: { lat: number; lng: number; zoom: number }) => {
      // Chercher différentes bibliothèques de carte
      // Mapbox GL JS
      if ((window as any).mapboxgl) {
        const mapElements = Array.from(document.querySelectorAll('.mapboxgl-map, [class*="mapbox"]'));
        for (const mapEl of mapElements) {
          const mapInstance = (mapEl as any)._mapboxgl;
          if (mapInstance && mapInstance.flyTo) {
            mapInstance.flyTo({
              center: [lng, lat],
              zoom: zoom,
              duration: 1000
            });
            return true;
          }
        }
      }

      // Leaflet
      if ((window as any).L && (window as any).L.map) {
        const maps = (window as any).L.map;
        for (let i = 0; i < maps.length; i++) {
          if (maps[i].setView) {
            maps[i].setView([lat, lng], zoom, { animate: true, duration: 1 });
            return true;
          }
        }
      }

      // Google Maps
      if ((window as any).google && (window as any).google.maps) {
        const mapElements = Array.from(document.querySelectorAll('[data-testid*="map"], .map-container'));
        for (const mapEl of mapElements) {
          const mapInstance = (mapEl as any).__googleMap;
          if (mapInstance && mapInstance.setCenter && mapInstance.setZoom) {
            mapInstance.setCenter({ lat, lng });
            mapInstance.setZoom(Math.round(zoom));
            return true;
          }
        }
      }

      // Essayer de trouver une instance de carte dans les variables globales
      for (const key in window) {
        try {
          const obj = (window as any)[key];
          if (obj && typeof obj === 'object') {
            if (obj.setView && typeof obj.setView === 'function') {
              obj.setView([lat, lng], zoom);
              return true;
            }
            if (obj.flyTo && typeof obj.flyTo === 'function') {
              obj.flyTo({ center: [lng, lat], zoom: zoom });
              return true;
            }
            if (obj.setCenter && typeof obj.setCenter === 'function' && obj.setZoom) {
              obj.setCenter({ lat, lng });
              obj.setZoom(Math.round(zoom));
              return true;
            }
          }
        } catch (e) {
          // Continuer
        }
      }

      return false;
    }, { lat: centerLat, lng: centerLng, zoom: zoomLevel });

    if (!moved) {
      // Méthode 3: Utiliser les interactions utilisateur (glisser-déposer)
      console.log('  Tentative de déplacement via interactions utilisateur...');
      
      // Trouver le conteneur de la carte
      const mapContainer = page.locator('[data-testid="map-container"], .map-container, [class*="map"]').first();
      
      if (await mapContainer.isVisible({ timeout: 2000 }).catch(() => false)) {
        // Obtenir la taille de la carte
        const box = await mapContainer.boundingBox();
        if (box) {
          // Calculer le déplacement nécessaire
          // On va simuler un glisser-déposer depuis le centre actuel vers le nouveau centre
          const centerX = box.x + box.width / 2;
          const centerY = box.y + box.height / 2;
          
          // Calculer approximativement le déplacement en pixels
          // 1 degré de latitude ≈ 111 km, donc pour un zoom donné, on peut estimer
          const zoomFactor = Math.pow(2, zoomLevel);
          const pixelsPerDegree = 256 * zoomFactor / 360;
          
          // Estimation grossière - on va juste essayer de cliquer et glisser
          await mapContainer.hover();
          await page.mouse.move(centerX, centerY);
          await page.mouse.down();
          
          // Déplacer vers une position différente (simulation)
          await page.mouse.move(centerX + 100, centerY + 100, { steps: 10 });
          await page.mouse.up();
          
          await page.waitForTimeout(1000);
        }
      }
    }

    // Attendre que la carte se stabilise
    await page.waitForTimeout(2000);
  }

  /**
   * Scrape une cellule en simulant le déplacement de la carte dans le navigateur
   */
  private async scrapeGridCellBrowser(
    page: Page,
    cell: GridCell,
    city: string
  ): Promise<string[]> {
    console.log(`\nScraping cellule ${cell.id} (navigateur)...`);
    console.log(`  BoundingBox: [${cell.boundingBox.southwest.lat.toFixed(6)}, ${cell.boundingBox.southwest.lng.toFixed(6)}] -> [${cell.boundingBox.northeast.lat.toFixed(6)}, ${cell.boundingBox.northeast.lng.toFixed(6)}]`);
    
    try {
      // Calculer le centre de la cellule
      const centerLat = (cell.boundingBox.southwest.lat + cell.boundingBox.northeast.lat) / 2;
      const centerLng = (cell.boundingBox.southwest.lng + cell.boundingBox.northeast.lng) / 2;

      // Intercepter les requêtes réseau pour récupérer les listings
      const listingUrls: string[] = [];
      const listingIds = new Set<string>();
      
      const responseHandler = async (response: any) => {
        const url = response.url();
        if (url.includes('MapViewportInfoQuery') || url.includes('explore') || url.includes('search')) {
          try {
            const data = await response.json();
            
            // Extraire les IDs des listings
            const findListingIds = (obj: any, ids: Set<string>): void => {
              if (!obj || typeof obj !== 'object') return;
              for (const key in obj) {
                if (key === 'id' && typeof obj[key] === 'string' && obj[key].match(/^\d+$/)) {
                  ids.add(obj[key]);
                } else if (key === 'listingId' && typeof obj[key] === 'string') {
                  ids.add(obj[key]);
                } else if (key === 'listing' && obj[key]?.id) {
                  ids.add(String(obj[key].id));
                } else if (typeof obj[key] === 'object') {
                  findListingIds(obj[key], ids);
                }
              }
            };
            
            findListingIds(data, listingIds);
          } catch (e) {
            // Ignorer les erreurs
          }
        }
      };

      // Mettre en place l'intercepteur
      page.on('response', responseHandler);

      // Déplacer la carte vers la position de la cellule en utilisant le bounding box réel
      await this.moveMapToPosition(page, cell.boundingBox, cell.zoomLevel);

      // Attendre que les nouvelles données se chargent
      await page.waitForTimeout(3000);

      // Récupérer les listings depuis la liste affichée à côté de la carte
      const listingCards = await page.locator('a[href*="/rooms/"]').all();
      for (const card of listingCards) {
        try {
          const href = await card.getAttribute('href');
          if (href) {
            // Utiliser le domaine français
            const fullUrl = href.startsWith('http') 
              ? href.replace('airbnb.com', 'airbnb.fr')
              : `https://www.airbnb.fr${href}`;
            const match = fullUrl.match(/\/rooms\/(\d+)/);
            if (match && match[1]) {
              listingIds.add(match[1]);
            }
          }
        } catch (e) {
          // Ignorer les erreurs
        }
      }

      // Convertir les IDs en URLs et filtrer les doublons
      Array.from(listingIds).forEach(id => {
        const url = `https://www.airbnb.fr/rooms/${id}`;
        if (!listingUrls.includes(url)) {
          listingUrls.push(url);
        }
      });

      // Filtrer les listings déjà scrappés
      const newListings = listingUrls.filter(url => {
        const match = url.match(/\/rooms\/(\d+)/);
        if (match && match[1]) {
          return !this.storage.listingExists(match[1]);
        }
        return true;
      });

      // Retirer l'intercepteur
      page.off('response', responseHandler);

      console.log(`  ✓ ${newListings.length} nouvelles annonces trouvées (${listingUrls.length} au total)`);
      return newListings;
    } catch (error) {
      console.error(`  Erreur lors du scraping de la cellule:`, error);
      return [];
    }
  }

  /**
   * Scrape une ville entière en utilisant la carte
   */
  async scrapeCityByMap(
    city: string, 
    zoomLevel: number = 16, // Par défaut: 16 (bon compromis), ajuster selon la densité
    useAPI: boolean = true,
    scrapeListings: boolean = false,
    batchSize: number = 5 // Nombre de cellules à traiter en parallèle
  ): Promise<void> {
    console.log(`\n=== Début du scraping par carte pour ${city} ===\n`);

    // Récupérer le bounding box de la ville
    const boundingBox = getCityBoundingBox(city);
    if (!boundingBox) {
      throw new Error(`Ville "${city}" non trouvée dans la base de données`);
    }

    console.log(`Bounding box de ${city}:`);
    console.log(`  Southwest: [${boundingBox.southwest.lat}, ${boundingBox.southwest.lng}]`);
    console.log(`  Northeast: [${boundingBox.northeast.lat}, ${boundingBox.northeast.lng}]`);

    // Créer la grille
    const grid = createGrid(boundingBox, zoomLevel, 10);
    console.log(`\nGrille créée: ${grid.length} cellules à scraper\n`);

    // Initialiser le suivi de progression
    this.progressTracker.initialize(city, zoomLevel, grid);
    console.log(`📊 Visualisation disponible:`);
    console.log(`   - Ouvrez data/map-visualization.html dans votre navigateur`);
    console.log(`   - Ou lancez: npm run serve-viz (dans un autre terminal)\n`);

    if (!this.browser) {
      throw new Error('Navigateur non initialisé');
    }

    let totalListings = 0; // Compte uniquement les annonces professionnelles
    let totalListingsFound = 0; // Compte toutes les annonces trouvées
    const allListingUrls: string[] = [];

    try {
      // Scraper les cellules par batch (en parallèle)
      console.log(`\n🔄 Traitement par batch de ${batchSize} cellules en parallèle\n`);
      
      for (let i = 0; i < grid.length; i += batchSize) {
        const batch = grid.slice(i, i + batchSize);
        const batchNumber = Math.floor(i / batchSize) + 1;
        const totalBatches = Math.ceil(grid.length / batchSize);
        
        console.log(`\n📦 Batch ${batchNumber}/${totalBatches} (${batch.length} cellules)`);

        // Marquer toutes les cellules du batch comme en cours
        batch.forEach(cell => {
          this.progressTracker.markCellScraping(cell.id);
        });

        // Traiter le batch en parallèle
        const batchPromises = batch.map(async (cell, index) => {
          // Créer une nouvelle page pour chaque cellule du batch
          const cellPage = await this.browser!.newPage();
          
          // Configurer la langue française pour éviter la popup de traduction
          await cellPage.setExtraHTTPHeaders({
            'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
          });
          
          // Définir les préférences de langue dans le contexte
          await cellPage.addInitScript(() => {
            Object.defineProperty(navigator, 'language', {
              get: () => 'fr-FR'
            });
            Object.defineProperty(navigator, 'languages', {
              get: () => ['fr-FR', 'fr', 'en-US', 'en']
            });
          });
          
          try {
            // Aller sur la page de recherche Airbnb avec domaine français
            await cellPage.goto(`https://www.airbnb.fr/s/${encodeURIComponent(city)}/homes`, {
              waitUntil: 'domcontentloaded',
              timeout: 60000,
            });

            await cellPage.waitForTimeout(2000);

            // Accepter les cookies
            try {
              const acceptButton = cellPage.locator('button:has-text("Accepter"), button:has-text("Accept")').first();
              if (await acceptButton.isVisible({ timeout: 2000 })) {
                await acceptButton.click();
                await cellPage.waitForTimeout(1000);
              }
            } catch (e) {
              // Pas de popup
            }

            // Fermer la popup de traduction si présente
            await this.closeTranslationPopup(cellPage);

            // Activer la vue carte si nécessaire
            try {
              const mapButton = cellPage.locator('button:has-text("Carte"), button:has-text("Map"), [aria-label*="Map"], [aria-label*="Carte"]').first();
              if (await mapButton.isVisible({ timeout: 3000 })) {
                await mapButton.click();
                await cellPage.waitForTimeout(2000);
              }
            } catch (e) {
              // Vue carte déjà active
            }

            // Délai progressif pour éviter les requêtes simultanées
            await cellPage.waitForTimeout(index * 500);

            // Scraper la cellule
            const listings = useAPI 
              ? await this.scrapeGridCellAPI(cellPage, cell, city)
              : await this.scrapeGridCellBrowser(cellPage, cell, city);

            // Marquer comme terminée (listingsFound sera mis à jour après le scraping des détails)
            // On passe 0 pour l'instant, sera mis à jour après
            this.progressTracker.markCellCompleted(cell.id, listings.length, 0);

            return { cellId: cell.id, listings, success: true };
          } catch (error) {
            console.error(`  ❌ Erreur cellule ${cell.id}:`, error);
            this.progressTracker.markCellError(cell.id);
            return { cellId: cell.id, listings: [], success: false };
          } finally {
            await cellPage.close();
          }
        });

        // Attendre que tout le batch soit terminé
        const batchResults = await Promise.allSettled(batchPromises);

        // Collecter les résultats et scraper les détails business immédiatement
        const newListingUrls: string[] = [];
        const cellListingsMap = new Map<string, string[]>(); // Map cellId -> listings[]
        let totalListingsInBatch = 0;
        batchResults.forEach((result, index) => {
          if (result.status === 'fulfilled' && result.value.success) {
            const cellId = result.value.cellId;
            const listings = result.value.listings;
            // Filtrer les doublons
            const uniqueListings = [...new Set(listings)];
            newListingUrls.push(...uniqueListings);
            cellListingsMap.set(cellId, uniqueListings);
            totalListingsInBatch += uniqueListings.length;
            totalListingsFound += uniqueListings.length;
            console.log(`  ✓ ${cellId}: ${uniqueListings.length} annonces trouvées`);
          } else {
            console.log(`  ✗ ${batch[index].id}: échec`);
          }
        });

        // Filtrer les doublons globaux dans le batch
        const uniqueNewListingUrls = [...new Set(newListingUrls)];

        // Scraper les détails business UNIQUEMENT pour les hôtes professionnels (en parallèle)
        if (uniqueNewListingUrls.length > 0) {
          console.log(`  📊 Résumé batch ${batchNumber}: ${totalListingsInBatch} annonces trouvées au total (${uniqueNewListingUrls.length} uniques)`);
          console.log(`  🔍 Vérification des hôtes professionnels pour ${uniqueNewListingUrls.length} annonces...`);
          
          const scrapePromises = uniqueNewListingUrls.map(async (listingUrl, idx) => {
            // Délai progressif pour éviter les requêtes simultanées
            await new Promise(resolve => setTimeout(resolve, idx * 300));
            
            try {
              // scrapeListing retourne null si l'hôte n'est pas professionnel
              const host = await this.listingScraper.scrapeListing(listingUrl, city);
              if (host && host.isProfessional) {
                return { listingUrl, host, success: true, isProfessional: true };
              } else {
                return { listingUrl, host: null, success: false, isProfessional: false };
              }
            } catch (error) {
              console.error(`  ⚠ Erreur scraping ${listingUrl}:`, error);
              return { listingUrl, host: null, success: false, isProfessional: false };
            }
          });

          const scrapeResults = await Promise.allSettled(scrapePromises);
          
          let scrapedHosts = 0;
          let nonProfessionalCount = 0;
          let errorCount = 0;
          scrapeResults.forEach((result) => {
            if (result.status === 'fulfilled') {
              if (result.value.success && result.value.host && result.value.isProfessional) {
                scrapedHosts++;
              } else if (!result.value.isProfessional) {
                nonProfessionalCount++;
              } else {
                errorCount++;
              }
            } else {
              errorCount++;
            }
          });
          
          console.log(`  ✅ ${scrapedHosts} annonces professionnelles trouvées et traitées`);
          if (nonProfessionalCount > 0) {
            console.log(`  ⚠ ${nonProfessionalCount} annonces non professionnelles (ignorées)`);
          }
          if (errorCount > 0) {
            console.log(`  ❌ ${errorCount} annonces avec erreur`);
          }
          
          // Mettre à jour le tracker avec les statistiques réelles pour chaque cellule du batch
          batch.forEach(cell => {
            const cellListings = cellListingsMap.get(cell.id) || [];
            const cellListingsFound = cellListings.length;
            
            // Compter les listings professionnels pour cette cellule
            const cellListingsProfessional = scrapeResults
              .filter((r, idx) => {
                if (r.status !== 'fulfilled') return false;
                const listingUrl = uniqueNewListingUrls[idx];
                return cellListings.includes(listingUrl) && r.value.success && r.value.isProfessional;
              }).length;
            
            this.progressTracker.markCellCompleted(cell.id, cellListingsFound, cellListingsProfessional);
          });
          
          // Ajouter uniquement les URLs des hôtes professionnels à la liste totale
          const professionalUrls = scrapeResults
            .filter(r => r.status === 'fulfilled' && r.value.success && r.value.isProfessional)
            .map(r => (r as PromiseFulfilledResult<any>).value.listingUrl);
          allListingUrls.push(...professionalUrls);
          totalListings += scrapedHosts; // Compter uniquement les professionnels
        }

        // Sauvegarder tous les 3 batches
        if ((batchNumber % 3 === 0) || (i + batchSize >= grid.length)) {
          console.log(`\n💾 Sauvegarde des données (batch ${batchNumber})...`);
          const stats = this.storage.getStats();
          console.log(`  ✓ ${stats.totalBusinessInfo} informations business sauvegardées`);
        }

      }

      console.log(`\n=== Résultats de la collecte ===`);
      console.log(`📊 Total annonces trouvées: ${totalListingsFound}`);
      console.log(`✅ Total annonces professionnelles traitées: ${totalListings}`);
      console.log(`⚠️  Annonces non professionnelles ignorées: ${totalListingsFound - totalListings}`);

      // Les détails business ont déjà été scrappés pendant la collecte
      const stats = this.storage.getStats();
      const allBusinessInfo = this.storage.getAllBusinessInfo();
      
      console.log(`\n=== Statistiques finales ===`);
      console.log(`Annonces trouvées au total: ${totalListingsFound}`);
      console.log(`Annonces professionnelles traitées: ${totalListings}`);
      console.log(`Total informations business sauvegardées: ${stats.totalBusinessInfo}`);
      
      console.log(`\n=== Informations business collectées ===`);
      console.log(`Total: ${allBusinessInfo.length}`);
      console.log(`  - Avec nom d'entreprise: ${allBusinessInfo.filter(b => b.businessName).length}`);
      console.log(`  - Avec adresse: ${allBusinessInfo.filter(b => b.businessAddress).length}`);
      console.log(`  - Avec email: ${allBusinessInfo.filter(b => b.businessEmail).length}`);
      console.log(`  - Avec téléphone: ${allBusinessInfo.filter(b => b.businessPhone).length}`);
      console.log(`  - Avec numéro d'enregistrement: ${allBusinessInfo.filter(b => b.businessRegistrationNumber).length}`);
    } catch (error) {
      console.error('Erreur lors du scraping:', error);
      throw error;
    }
  }
}

