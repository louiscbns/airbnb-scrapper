import * as fs from 'fs';
import * as path from 'path';
import { BoundingBox, GridCell } from './geo-utils';

const PROGRESS_FILE = path.join(__dirname, '../data/map-progress.json');

export interface ScrapedCell {
  id: string;
  boundingBox: BoundingBox;
  scrapedAt: string;
  listingsCount: number; // Nombre d'annonces professionnelles traitées
  listingsFound: number; // Nombre total d'annonces trouvées
  status: 'pending' | 'scraping' | 'completed' | 'error';
}

export interface MapProgress {
  city: string;
  zoomLevel: number;
  totalCells: number;
  scrapedCells: ScrapedCell[];
  allCells: GridCell[];
  totalListingsFound: number; // Total annonces trouvées
  totalListingsProfessional: number; // Total annonces professionnelles
  lastUpdate: string;
}

export class MapProgressTracker {
  private progress: MapProgress;

  constructor() {
    this.progress = this.loadProgress();
  }

  private loadProgress(): MapProgress {
    if (fs.existsSync(PROGRESS_FILE)) {
      try {
        const content = fs.readFileSync(PROGRESS_FILE, 'utf-8');
        return JSON.parse(content);
      } catch (error) {
        console.error('Erreur lors du chargement du progrès:', error);
      }
    }
    return this.getEmptyProgress();
  }

  private getEmptyProgress(): MapProgress {
    return {
      city: '',
      zoomLevel: 0,
      totalCells: 0,
      scrapedCells: [],
      allCells: [],
      totalListingsFound: 0,
      totalListingsProfessional: 0,
      lastUpdate: new Date().toISOString(),
    };
  }

  initialize(city: string, zoomLevel: number, grid: GridCell[]): void {
    this.progress = {
      city,
      zoomLevel,
      totalCells: grid.length,
      scrapedCells: [],
      allCells: grid,
      totalListingsFound: 0,
      totalListingsProfessional: 0,
      lastUpdate: new Date().toISOString(),
    };
    this.saveProgress();
  }

  markCellScraping(cellId: string): void {
    const cell = this.progress.allCells.find(c => c.id === cellId);
    if (cell) {
      const existing = this.progress.scrapedCells.find(c => c.id === cellId);
      if (!existing) {
        this.progress.scrapedCells.push({
          id: cellId,
          boundingBox: cell.boundingBox,
          scrapedAt: new Date().toISOString(),
          listingsCount: 0,
          listingsFound: 0,
          status: 'scraping',
        });
      } else {
        existing.status = 'scraping';
        existing.scrapedAt = new Date().toISOString();
      }
      this.saveProgress();
    }
  }

  markCellCompleted(cellId: string, listingsFound: number, listingsProfessional: number): void {
    const existing = this.progress.scrapedCells.find(c => c.id === cellId);
    if (existing) {
      existing.status = 'completed';
      existing.listingsFound = listingsFound;
      existing.listingsCount = listingsProfessional;
      existing.scrapedAt = new Date().toISOString();
    } else {
      const cell = this.progress.allCells.find(c => c.id === cellId);
      if (cell) {
        this.progress.scrapedCells.push({
          id: cellId,
          boundingBox: cell.boundingBox,
          scrapedAt: new Date().toISOString(),
          listingsFound,
          listingsCount: listingsProfessional,
          status: 'completed',
        });
      }
    }
    
    // Mettre à jour les totaux globaux
    this.progress.totalListingsFound = this.progress.scrapedCells.reduce(
      (sum, cell) => sum + (cell.listingsFound || 0), 0
    );
    this.progress.totalListingsProfessional = this.progress.scrapedCells.reduce(
      (sum, cell) => sum + (cell.listingsCount || 0), 0
    );
    
    this.progress.lastUpdate = new Date().toISOString();
    this.saveProgress();
  }

  markCellError(cellId: string): void {
    const existing = this.progress.scrapedCells.find(c => c.id === cellId);
    if (existing) {
      existing.status = 'error';
      existing.scrapedAt = new Date().toISOString();
    }
    this.saveProgress();
  }

  getProgress(): MapProgress {
    return this.progress;
  }

  private saveProgress(): void {
    const dataDir = path.dirname(PROGRESS_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    this.progress.lastUpdate = new Date().toISOString();
    fs.writeFileSync(PROGRESS_FILE, JSON.stringify(this.progress, null, 2), 'utf-8');
  }
}

