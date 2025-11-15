import * as fs from 'fs';
import * as path from 'path';
import { ScrapedData, Host, Listing } from './types';

const DATA_FILE = path.join(__dirname, '../data/scraped-data.json');

export class DataStorage {
  private data: ScrapedData;

  constructor() {
    this.data = this.loadData();
  }

  private loadData(): ScrapedData {
    const dataDir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    if (fs.existsSync(DATA_FILE)) {
      try {
        const content = fs.readFileSync(DATA_FILE, 'utf-8');
        return JSON.parse(content);
      } catch (error) {
        console.error('Erreur lors du chargement des données:', error);
        return this.getEmptyData();
      }
    }
    return this.getEmptyData();
  }

  private getEmptyData(): ScrapedData {
    return {
      hosts: [],
      listings: [],
      lastUpdate: new Date().toISOString(),
    };
  }

  private saveData(): void {
    this.data.lastUpdate = new Date().toISOString();
    fs.writeFileSync(DATA_FILE, JSON.stringify(this.data, null, 2), 'utf-8');
  }

  /**
   * Vérifie si un hôte existe déjà
   */
  hostExists(hostId: string): boolean {
    return this.data.hosts.some((h) => h.id === hostId);
  }

  /**
   * Vérifie si un logement existe déjà
   */
  listingExists(listingId: string): boolean {
    return this.data.listings.some((l) => l.id === listingId);
  }

  /**
   * Ajoute ou met à jour un hôte
   */
  addOrUpdateHost(host: Host): void {
    const existingIndex = this.data.hosts.findIndex((h) => h.id === host.id);
    if (existingIndex >= 0) {
      // Mise à jour : fusionner les listings
      const existingHost = this.data.hosts[existingIndex];
      const existingListingIds = new Set(existingHost.listings.map((l) => l.id));
      const newListings = host.listings.filter((l) => !existingListingIds.has(l.id));
      existingHost.listings = [...existingHost.listings, ...newListings];
      // Mettre à jour les autres champs si disponibles
      if (host.firstName) existingHost.firstName = host.firstName;
      if (host.lastName) existingHost.lastName = host.lastName;
      if (host.fullName) existingHost.fullName = host.fullName;
      existingHost.scrapedAt = new Date().toISOString();
    } else {
      this.data.hosts.push(host);
    }
    this.saveData();
  }

  /**
   * Ajoute un logement s'il n'existe pas déjà
   */
  addListing(listing: Listing): void {
    if (!this.listingExists(listing.id)) {
      this.data.listings.push(listing);
      this.saveData();
    }
  }

  /**
   * Récupère tous les hôtes
   */
  getAllHosts(): Host[] {
    return this.data.hosts;
  }

  /**
   * Récupère tous les logements
   */
  getAllListings(): Listing[] {
    return this.data.listings;
  }

  /**
   * Récupère les statistiques
   */
  getStats() {
    return {
      totalHosts: this.data.hosts.length,
      totalListings: this.data.listings.length,
      professionalHosts: this.data.hosts.filter((h) => h.isProfessional).length,
      lastUpdate: this.data.lastUpdate,
    };
  }
}

