import type { PastEmail } from "@/lib/domain/schemas";
import { CITY } from "./config";

/**
 * Approved past emails library (inventory INV-PAST-EMAILS): voice examples only. They teach rhythm and vocabulary;
 * facts in them are never reused (they may be out of date), so they deliberately carry no prices or dated offers.
 * Written by the team in each brand's public voice — not real Marriott emails. SAMPLE data.
 */
const GROUNDED = "Written by the team in the brand's public voice (brand website and social copy); not a real Marriott email.";

export const pastEmails: PastEmail[] = [
  {
    id: "PE-W-01",
    brandId: "w-hotels",
    approvedOn: "2026-06-12",
    subject: "Summer, but louder",
    preheader: "The rooftop is open. Your plans just changed.",
    body: `Sun's up. Volume's up.\n\nThe rooftop is back in session, and the playlist is already better than your group chat. Grab a lounger, order something cold and let the city do its thing below you.\n\nNeed a table, a ride, a reset? Ask. That's what we're here for.\n\nSee you up top.`,
    voiceNotes: "Short, punchy lines; second person; nightlife and music cues; confident, a little cheeky; no hype words like 'cheap'.",
    inventoryId: "INV-PAST-EMAILS",
    groundedIn: GROUNDED,
  },
  {
    id: "PE-W-02",
    brandId: "w-hotels",
    approvedOn: "2026-09-03",
    subject: `${CITY}, after hours`,
    preheader: "Design-forward rooms. Late nights. Zero apologies.",
    body: `Check in. Dress up. Head out.\n\nYour room is the pre-game: bold design, big windows, a bed you'll actually miss. The lounge takes it from there, with DJs who know exactly when to drop the next track.\n\nThe night is yours. We just set the stage.`,
    voiceNotes: "Imperative openers; design + nightlife; playful confidence; rhythm of three.",
    inventoryId: "INV-PAST-EMAILS",
    groundedIn: GROUNDED,
  },
  {
    id: "PE-CY-01",
    brandId: "courtyard",
    approvedOn: "2026-05-20",
    subject: "Your next work trip, made simple",
    preheader: "Comfortable rooms, a good workspace and breakfast nearby.",
    body: `Traveling for work this season? We'll keep things easy.\n\nOur rooms come with a real desk and plenty of outlets, so you can finish the deck before dinner. Start the morning at The Bistro, then head out with time to spare.\n\nWhen the meetings wrap up, unwind with a workout or a quiet evening in.`,
    voiceNotes: "Practical benefit first; plain, upbeat language; complete sentences; balance of productivity and comfort; no nightlife slang.",
    inventoryId: "INV-PAST-EMAILS",
    groundedIn: GROUNDED,
  },
  {
    id: "PE-CY-02",
    brandId: "courtyard",
    approvedOn: "2026-08-14",
    subject: `A weekend in ${CITY}, without the fuss`,
    preheader: "Easy check-in, a comfortable room and a central location.",
    body: `Planning a weekend away? We've made it simple.\n\nWe're a short walk from downtown, so you can spend less time getting around and more time enjoying the city. After a full day, come back to a comfortable room and a good night's sleep.\n\nWe look forward to welcoming you.`,
    voiceNotes: "Friendly and efficient; reassuring; clear calls to action; avoids hype and superlatives.",
    inventoryId: "INV-PAST-EMAILS",
    groundedIn: GROUNDED,
  },
];
