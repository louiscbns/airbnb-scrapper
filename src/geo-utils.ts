// Import du package de bounding boxes français
// Le package expose communes via lib/communes.js qui charge dist/communes.json
const communes = require('@etalab/fr-bounding-boxes/lib/communes');

export interface BoundingBox {
  southwest: { lat: number; lng: number };
  northeast: { lat: number; lng: number };
}

export interface GridCell {
  id: string;
  boundingBox: BoundingBox;
  zoomLevel: number;
}

/**
 * Récupère le bounding box d'une ville française
 * Format bbox du package: [minLng, minLat, maxLng, maxLat]
 */
export function getCityBoundingBox(cityName: string): BoundingBox | null {
  // Chercher la commune (insensible à la casse et aux accents)
  const normalizedCityName = cityName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, ''); // Supprimer les accents

  const commune = communes.find((c: any) => {
    const normalizedName = c.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return normalizedName === normalizedCityName;
  });

  if (!commune || !commune.bbox) {
    return null;
  }

  // Format bbox: [minLng, minLat, maxLng, maxLat]
  const [minLng, minLat, maxLng, maxLat] = commune.bbox;

  return {
    southwest: { lat: minLat, lng: minLng },
    northeast: { lat: maxLat, lng: maxLng },
  };
}

/**
 * Calcule la taille d'une cellule de grille en degrés selon le zoom level
 * Basé sur la formule: taille ≈ 360 / (2^zoomLevel)
 */
function getCellSize(zoomLevel: number): { lat: number; lng: number } {
  // Approximation: à zoom 13, une cellule fait environ 0.044 degrés (lat) et 0.044 * cos(lat) (lng)
  // Pour zoom 13: ~5km en latitude, ~3-4km en longitude (selon la latitude)
  const baseSize = 360 / Math.pow(2, zoomLevel);
  
  // Ajustement pour la latitude moyenne de la France (~46°)
  const avgLat = 46;
  const latSize = baseSize;
  const lngSize = baseSize * Math.cos((avgLat * Math.PI) / 180);

  return { lat: latSize, lng: lngSize };
}

/**
 * Divise un bounding box en grille de cellules
 */
export function createGrid(
  boundingBox: BoundingBox,
  zoomLevel: number = 13,
  overlapPercent: number = 10
): GridCell[] {
  const cells: GridCell[] = [];
  const cellSize = getCellSize(zoomLevel);
  
  // Ajuster la taille pour le chevauchement
  const overlapFactor = 1 - overlapPercent / 100;
  const adjustedLatSize = cellSize.lat * overlapFactor;
  const adjustedLngSize = cellSize.lng * overlapFactor;

  const { southwest, northeast } = boundingBox;
  const totalLat = northeast.lat - southwest.lat;
  const totalLng = northeast.lng - southwest.lng;

  // Calculer le nombre de cellules nécessaires
  const numCellsLat = Math.ceil(totalLat / adjustedLatSize);
  const numCellsLng = Math.ceil(totalLng / adjustedLngSize);

  console.log(`Création d'une grille ${numCellsLat}x${numCellsLng} (${numCellsLat * numCellsLng} cellules)`);
  console.log(`Taille cellule: ~${(adjustedLatSize * 111).toFixed(2)}km x ~${(adjustedLngSize * 111 * Math.cos((southwest.lat * Math.PI) / 180)).toFixed(2)}km`);

  let cellId = 0;
  for (let i = 0; i < numCellsLat; i++) {
    for (let j = 0; j < numCellsLng; j++) {
      const cellSouthwest = {
        lat: southwest.lat + i * adjustedLatSize,
        lng: southwest.lng + j * adjustedLngSize,
      };

      const cellNortheast = {
        lat: Math.min(
          cellSouthwest.lat + cellSize.lat,
          northeast.lat
        ),
        lng: Math.min(
          cellSouthwest.lng + cellSize.lng,
          northeast.lng
        ),
      };

      cells.push({
        id: `cell-${cellId++}`,
        boundingBox: {
          southwest: cellSouthwest,
          northeast: cellNortheast,
        },
        zoomLevel,
      });
    }
  }

  return cells;
}

/**
 * Formate un bounding box pour l'API Airbnb
 */
export function formatBoundingBoxForAPI(boundingBox: BoundingBox): {
  southwest: { lat: number; lng: number };
  northeast: { lat: number; lng: number };
} {
  return {
    southwest: {
      lat: parseFloat(boundingBox.southwest.lat.toFixed(10)),
      lng: parseFloat(boundingBox.southwest.lng.toFixed(10)),
    },
    northeast: {
      lat: parseFloat(boundingBox.northeast.lat.toFixed(10)),
      lng: parseFloat(boundingBox.northeast.lng.toFixed(10)),
    },
  };
}

