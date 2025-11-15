export interface Host {
  id: string;
  profileUrl: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  isProfessional: boolean;
  listings: Listing[];
  scrapedAt: string;
}

export interface Listing {
  id: string;
  url: string;
  title?: string;
  city: string;
  scrapedAt: string;
}

export interface ScrapedData {
  hosts: Host[];
  listings: Listing[];
  lastUpdate: string;
}

