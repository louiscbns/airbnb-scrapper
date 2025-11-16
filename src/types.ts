export interface Host {
  id: string;
  profileUrl: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  isProfessional: boolean;
  businessName?: string;
  businessAddress?: string;
  businessEmail?: string;
  businessPhone?: string;
  businessRegistrationNumber?: string;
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

export interface BusinessInfo {
  listingId: string;
  hostId: string;
  businessName?: string;
  businessAddress?: string;
  businessEmail?: string;
  businessPhone?: string;
  businessRegistrationNumber?: string;
  scrapedAt: string;
}

export interface ScrapedData {
  hosts: Host[];
  listings: Listing[];
  businessInfo: BusinessInfo[];
  lastUpdate: string;
}

