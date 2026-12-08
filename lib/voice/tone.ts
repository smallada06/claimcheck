/** Pole order and source for the four tone dimensions. */
export const TONE_CITATION = {
  title: "The Four Dimensions of Tone of Voice",
  author: "Kate Moran",
  date: "July 17, 2016",
  url: "https://www.nngroup.com/articles/tone-of-voice-dimensions/",
} as const;

export const TONE_DIMENSIONS = [
  { id: "funny_serious", label: "Funny ↔ serious", first: "funny", second: "serious" },
  { id: "formal_casual", label: "Formal ↔ casual", first: "formal", second: "casual" },
  { id: "respectful_irreverent", label: "Respectful ↔ irreverent", first: "respectful", second: "irreverent" },
  { id: "enthusiastic_matter_of_fact", label: "Enthusiastic ↔ matter-of-fact", first: "enthusiastic", second: "matter-of-fact" },
] as const;

export type ToneDimensionId = (typeof TONE_DIMENSIONS)[number]["id"];
export const toneScore = (position: number, target: number) => Math.max(1, Math.min(5, 5 - Math.abs(position - target)));
