/** Draft, never apply, a sample-grounded voice profile for Brand Standards review. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { brandPacks } from "@/data/brand-packs";
import { draftVoiceProfile, VOICE_LLM_REQUIRED } from "@/lib/llm/voice-profile";
import { llmProvider } from "@/lib/llm/config";
import { voiceProposalPaths, type VoiceSample } from "@/lib/voice/profile-proposal";

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

async function main() {
  const [brandId, ...files] = process.argv.slice(2);
  if (!brandId || !files.length) throw new Error("Usage: npm run voice:extract -- <brandId> <sample.txt|sample.md> [...]");
  const brand = brandPacks.find((pack) => pack.id === brandId);
  if (!brand) throw new Error(`Unknown brand id: ${brandId}. Available: ${brandPacks.map((pack) => pack.id).join(", ")}`);
  for (const file of files) if (!/\.(txt|md)$/i.test(file)) throw new Error(`Sample must be a .txt or .md file: ${file}`);
  if (!llmProvider()) {
    const command = `ANTHROPIC_API_KEY='your-anthropic-api-key' npm run voice:extract -- ${[brandId, ...files].map(quote).join(" ")}`;
    throw new Error(`${VOICE_LLM_REQUIRED}\nRun with a key: ${command}`);
  }
  const samples: VoiceSample[] = await Promise.all(files.map(async (file) => ({ source: path.basename(file), text: await readFile(file, "utf8") })));
  const result = await draftVoiceProfile(brand, samples);
  if (!result.ok) throw new Error(result.error);
  const targets = voiceProposalPaths(brand.id, result.value.proposal.date);
  // These are the script's only write targets. The pure path builder restricts them to proposals/.
  await mkdir("proposals", { recursive: true });
  await writeFile(targets.json, JSON.stringify(result.value.proposal, null, 2) + "\n", { flag: "wx" });
  await writeFile(targets.markdown, result.value.markdown + "\n", { flag: "wx" });
  console.log(`Wrote ${targets.json} and ${targets.markdown}. Brand Standards review required; /data was not changed.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
