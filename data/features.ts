import type { Feature } from "@/lib/domain/schemas";

/**
 * Feature lexicon: amenities and perks a hotel, offer or loyalty program can provide, with the phrases that refer
 * to them in email copy. Shared by the property fact sheets, offers, loyalty perks and the claim extractor.
 * Written before the test corpus (anti-overfitting): synonyms are generic hospitality vocabulary.
 */
export const features: Feature[] = [
  // Amenities
  // A pool claim names a kind of pool or just "pool" (E9): either kind backs a bare "pool", but an indoor pool never backs
  // "rooftop pool". "Outdoor pool" stays generic: no hotel's fact sheet says whether its pool is outdoors.
  { id: "rooftop_pool", label: "Rooftop pool", kind: "amenity", parent: "pool", synonyms: ["rooftop pool", "rooftop swimming pool", "rooftop pools"] },
  { id: "indoor_pool", label: "Indoor pool", kind: "amenity", parent: "pool", synonyms: ["indoor pool", "heated indoor pool", "indoor heated pool", "indoor swimming pool"] },
  { id: "pool", label: "Pool", kind: "amenity", synonyms: ["swimming pool", "heated pool", "pool deck", "outdoor pool", "pool", "take a dip", "taking a dip", "swim laps", "swimming laps", "poolside", "pool side", "dip in the pool", "lounge by the pool", "relax by the pool"] },
  { id: "spa", label: "Spa", kind: "amenity", synonyms: ["spa treatments", "spa treatment", "massage", "spa"] },
  { id: "valet", label: "Valet parking", kind: "amenity", synonyms: ["valet parking", "valet"] },
  { id: "self_parking", label: "Self-parking", kind: "amenity", synonyms: ["self-parking", "self parking", "on-site parking", "garage parking", "parking"] },
  { id: "fitness_center", label: "Fitness center", kind: "amenity", synonyms: ["fitness center", "fitness centre", "fitness studio", "workout room", "gym"] },
  { id: "bar_lounge", label: "Bar / lounge", kind: "amenity", synonyms: ["rooftop bar", "lobby bar", "cocktail bar", "cocktail lounge", "lounge", "bar"] },
  { id: "restaurant", label: "Restaurant", kind: "amenity", synonyms: ["restaurant", "bistro", "dining room"] },
  { id: "meeting_space", label: "Meeting space", kind: "amenity", synonyms: ["meeting space", "meeting rooms", "meeting room", "event space", "boardroom"] },
  { id: "wifi", label: "Wi-Fi", kind: "amenity", synonyms: ["wi-fi", "wifi", "wireless internet", "internet access", "high-speed internet", "high speed internet", "broadband", "internet"] },
  { id: "pet_friendly", label: "Pet-friendly", kind: "amenity", synonyms: ["pet-friendly", "pet friendly", "pets welcome", "dog-friendly", "dog friendly", "dogs welcome"] },
  { id: "airport_shuttle", label: "Airport shuttle / car service", kind: "amenity", synonyms: ["airport shuttle", "airport transfers", "airport transfer", "the hotel shuttle", "shuttle service", "our shuttle", "car service", "private car", "town car", "chauffeur service", "chauffeur", "airport pickup", "airport pick-up", "airport ride", "airport car", "shuttle"] },
  { id: "ev_charging", label: "EV charging", kind: "amenity", synonyms: ["ev charging", "electric vehicle charging", "ev chargers", "ev charger"] },
  { id: "room_service", label: "Room service", kind: "amenity", synonyms: ["room service", "in-room dining"] },
  { id: "hot_tub", label: "Hot tub", kind: "amenity", synonyms: ["hot tubs", "hot tub", "jacuzzis", "jacuzzi", "whirlpools", "whirlpool", "spa tub", "plunge pool"] },
  { id: "sauna", label: "Sauna", kind: "amenity", synonyms: ["saunas", "sauna"] },
  { id: "steam_room", label: "Steam room", kind: "amenity", synonyms: ["steam rooms", "steam room", "steam bath", "hammam"] },
  { id: "kids_club", label: "Kids club", kind: "amenity", synonyms: ["kids club", "kids' club", "children's club"] },
  // Fact-sheet items added with the Marriott-scale registry (generic hotel fact-sheet vocabulary).
  { id: "concierge", label: "Concierge", kind: "amenity", synonyms: ["concierge service", "concierge desk", "concierge team", "concierge"] },
  { id: "business_center", label: "Business center", kind: "amenity", synonyms: ["business center", "business centre", "print station", "printing station"] },
  { id: "laundry", label: "Laundry", kind: "amenity", synonyms: ["guest laundry", "laundry service", "laundry facilities", "dry cleaning", "laundry"] },
  { id: "accessible_rooms", label: "Accessible rooms", kind: "amenity", synonyms: ["accessible rooms", "accessible room", "roll-in showers", "roll-in shower", "mobility-accessible rooms"] },
  { id: "market", label: "24/7 market", kind: "amenity", synonyms: ["24/7 market", "grab-and-go market", "grab-and-go snacks", "convenience market"] },
  { id: "club_lounge", label: "Club / executive lounge", kind: "amenity", synonyms: ["club lounge", "executive lounge", "club level", "lounge access"] },
  { id: "kitchenette", label: "Kitchenette", kind: "amenity", synonyms: ["kitchenettes", "kitchenette", "full kitchen", "in-room kitchen"] },
  { id: "bike_rental", label: "Bikes", kind: "amenity", synonyms: ["bike rentals", "bike rental", "bicycle rentals", "city bikes", "loaner bikes"] },
  { id: "mobile_key", label: "Mobile check-in and Mobile Key", kind: "amenity", synonyms: ["mobile key", "digital key", "mobile check-in", "mobile checkin", "contactless check-in"] },
  // Perks
  { id: "breakfast", label: "Breakfast", kind: "perk", synonyms: ["breakfast for two", "daily breakfast", "breakfast buffet", "breakfast"] },
  { id: "late_checkout", label: "Late checkout", kind: "perk", synonyms: ["late checkout", "late check-out", "late check out", "later checkout", "check out as late as", "check-out as late as", "checkout as late as"] },
  { id: "early_checkin", label: "Early check-in", kind: "perk", synonyms: ["early check-in", "early checkin"] },
  { id: "welcome_drink", label: "Welcome cocktail", kind: "perk", synonyms: ["welcome cocktails", "welcome cocktail", "welcome drinks", "welcome drink", "signature cocktail", "drinks on arrival", "drink on arrival", "cocktails on arrival", "cocktail on arrival", "arrival drink", "arrival cocktail"] },
  { id: "room_upgrade", label: "Room upgrade", kind: "perk", synonyms: ["room upgrade", "suite upgrade", "complimentary upgrade"] },
  { id: "dining_credit", label: "Dining credit", kind: "perk", synonyms: ["dining credit", "food and beverage credit", "f&b credit"] },
  { id: "spa_credit", label: "Spa credit", kind: "perk", synonyms: ["spa credit"] },
  { id: "cabana", label: "Cabana", kind: "perk", synonyms: ["cabana", "daybed"] },
  { id: "bottle_service", label: "Bottle service", kind: "perk", synonyms: ["bottle service"] },
  { id: "champagne", label: "Champagne", kind: "perk", synonyms: ["champagne", "prosecco", "sparkling wine", "bubbly"] },
  { id: "live_dj", label: "Live DJ sets", kind: "perk", synonyms: ["live dj sets", "live dj", "dj sets", "dj"] },
  { id: "welcome_gift", label: "Elite welcome gift", kind: "perk", synonyms: ["welcome gift", "welcome amenity", "welcome points"] },
];

export const featureById = new Map(features.map((f) => [f.id, f]));

/** Feature ids a fact-sheet entry may answer a claim about `featureId` with: itself, its kinds, and its parent. */
export function relatedFeatureIds(featureId: string, list: Feature[] = features): { kinds: string[]; parent?: string } {
  return { kinds: list.filter((f) => f.parent === featureId).map((f) => f.id), parent: list.find((f) => f.id === featureId)?.parent };
}
