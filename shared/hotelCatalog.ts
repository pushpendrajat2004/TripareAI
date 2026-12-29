import type { HotelRate, SupplierId } from './types';

interface CityInventory {
  city: string;
  supplierA: HotelRate[];
  supplierB: HotelRate[];
}

const KNOWN_CITIES: Record<string, CityInventory> = {
  'new york': {
    city: 'New York',
    supplierA: [
      { hotelId: 'nyc-mercer-101', name: 'The Mercer House', price: 218 },
      { hotelId: 'nyc-hudson-204', name: 'Hudson Yard Inn', price: 184 },
      { hotelId: 'nyc-gramercy-308', name: 'Gramercy Park Lodge', price: 262 },
    ],
    supplierB: [
      { hotelId: 'nyc-hudson-204', name: 'Hudson Yard Inn', price: 196 },
      { hotelId: 'nyc-chelsea-402', name: 'Chelsea Terrace Hotel', price: 205 },
      { hotelId: 'nyc-bryant-511', name: 'Bryant Corner Suites', price: 249 },
    ],
  },
  'san francisco': {
    city: 'San Francisco',
    supplierA: [
      { hotelId: 'sfo-embarcadero-12', name: 'Embarcadero Harbor Hotel', price: 229 },
      { hotelId: 'sfo-nobhill-44', name: 'Nob Hill Court', price: 208 },
    ],
    supplierB: [
      { hotelId: 'sfo-nobhill-44', name: 'Nob Hill Court', price: 194 },
      { hotelId: 'sfo-soMa-88', name: 'SoMa Loft Residences', price: 235 },
    ],
  },
  london: {
    city: 'London',
    supplierA: [
      { hotelId: 'lon-covent-01', name: 'Covent Row Hotel', price: 242 },
      { hotelId: 'lon-soho-19', name: 'Soho Square House', price: 215 },
    ],
    supplierB: [
      { hotelId: 'lon-bloomsbury-07', name: 'Bloomsbury Townhouse', price: 219 },
      { hotelId: 'lon-soho-19', name: 'Soho Square House', price: 224 },
    ],
  },
  tokyo: {
    city: 'Tokyo',
    supplierA: [
      { hotelId: 'tyo-shinjuku-03', name: 'Shinjuku Cedar Hotel', price: 168 },
      { hotelId: 'tyo-ginza-21', name: 'Ginza Lantern Stay', price: 212 },
    ],
    supplierB: [
      { hotelId: 'tyo-shinjuku-03', name: 'Shinjuku Cedar Hotel', price: 159 },
      { hotelId: 'tyo-shibuya-15', name: 'Shibuya Crossing Suites', price: 189 },
    ],
  },
  paris: {
    city: 'Paris',
    supplierA: [
      { hotelId: 'par-marais-09', name: 'Hotel Le Marais Courtyard', price: 238 },
      { hotelId: 'par-opera-27', name: 'Opera Grand Residence', price: 274 },
    ],
    supplierB: [
      { hotelId: 'par-saintgermain-11', name: 'Saint-Germain Atelier', price: 231 },
      { hotelId: 'par-marais-09', name: 'Hotel Le Marais Courtyard', price: 246 },
    ],
  },
  chicago: {
    city: 'Chicago',
    supplierA: [
      { hotelId: 'chi-river-04', name: 'River North Pavilion', price: 176 },
      { hotelId: 'chi-loop-18', name: 'The Loop Exchange Hotel', price: 192 },
    ],
    supplierB: [
      { hotelId: 'chi-river-04', name: 'River North Pavilion', price: 176 },
      { hotelId: 'chi-millennium-30', name: 'Millennium Gate Inn', price: 188 },
    ],
  },
};

export const SUGGESTED_CITIES: readonly string[] = [
  'New York',
  'San Francisco',
  'London',
  'Tokyo',
  'Paris',
  'Chicago',
];

function deterministicHash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function getDatePriceAdjustment(checkIn?: string): number {
  if (!checkIn) return 0;
  const parsed = Date.parse(`${checkIn}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return 0;
  const dayOfWeek = new Date(parsed).getUTCDay();
  // Weekend check-ins carry a modest deterministic bump
  return dayOfWeek === 5 || dayOfWeek === 6 ? 24 : 0;
}

export function getCatalogHotels(
  supplier: SupplierId,
  rawCity: string,
  checkIn?: string,
  priceOffset = 0,
  forcePrice?: number,
): HotelRate[] {
  const normalizedCity = rawCity.trim().toLowerCase();
  const known = KNOWN_CITIES[normalizedCity];
  const dateAdj = getDatePriceAdjustment(checkIn);

  let baseList: HotelRate[];
  if (known) {
    baseList = known[supplier];
  } else {
    const cleanCity = rawCity.trim() || 'City Center';
    const seed = deterministicHash(normalizedCity || 'default');
    const slug = normalizedCity.replace(/[^a-z0-9]+/g, '-').slice(0, 12) || 'city';
    const basePrice = 140 + (seed % 110);
    const deltaB = ((seed >> 4) % 2 ? 1 : -1) * (8 + (seed % 17));
    baseList =
      supplier === 'supplierA'
        ? [
            { hotelId: `${slug}-central-01`, name: `${cleanCity} Central Hotel`, price: basePrice },
            { hotelId: `${slug}-park-02`, name: `${cleanCity} Park Suites`, price: basePrice + 38 },
          ]
        : [
            {
              hotelId: `${slug}-central-01`,
              name: `${cleanCity} Central Hotel`,
              price: Math.max(85, basePrice + deltaB),
            },
            { hotelId: `${slug}-harbor-03`, name: `${cleanCity} Quarter Inn`, price: basePrice + 29 },
          ];
  }

  return baseList.map((hotel, index) => {
    if (typeof forcePrice === 'number' && Number.isFinite(forcePrice) && forcePrice > 0) {
      return {
        ...hotel,
        price: index === 0 ? Math.round(forcePrice * 100) / 100 : Math.round((forcePrice + 28) * 100) / 100,
      };
    }
    return {
      ...hotel,
      price: Math.max(45, Math.round((hotel.price + dateAdj + priceOffset) * 100) / 100),
    };
  });
}
