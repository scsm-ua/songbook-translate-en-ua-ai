import fs from "fs/promises";
import path from "path";
import { extractVersesTranslation } from "./song-verses-utils.js";

// ============================================================================
// CONFIGURATION
// ============================================================================

const config = await loadConfig();

const INPUT_FOLDER = config.translitFolder; // texts/ua-in/songs
const OUTPUT_FOLDER = config.outputPartsFixedSymbolsFolder;

async function loadConfig() {
	const cfg = JSON.parse(await fs.readFile("config.json", "utf8"));
	return cfg;
}

// ============================================================================
// FILE UTILITIES
// ============================================================================

async function readFileSafe(file) {
	try {
		return await fs.readFile(file, "utf8");
	} catch {
		return null;
	}
}

async function ensureDir(folder) {
	try {
		await fs.mkdir(folder, { recursive: true });
	} catch {}
}

// ============================================================================
// YAML PARSING
// ============================================================================

function hasTranslationNoField(content) {
	// Check if the file has translation: 'no' or translation: "no" in YAML front matter
	const yamlMatch = content.match(/^---\n([\s\S]*?)\n---/);
	if (!yamlMatch) return false;
	
	const yamlContent = yamlMatch[1];
	return yamlContent.includes("translation: 'no'") || yamlContent.includes('translation: "no"') || yamlContent.includes('translation: no');
}

// ============================================================================
// MAIN PROCESSING
// ============================================================================

async function processFile(filename, { debugMode = false } = {}) {
	const baseName = path.basename(filename);
	const inputPath = path.join(INPUT_FOLDER, filename);
	const content = await readFileSafe(inputPath);
	
	if (!content) {
		console.error(`⚠ File not found or unreadable: ${inputPath}`);
		return { status: 'skipped', reason: 'not found' };
	}
	
	// Skip files that have translation: 'no'
	if (hasTranslationNoField(content)) {
		if (debugMode) {
			console.log(`⊘ Skipped (has translation:'no'): ${filename}`);
		}
		return { status: 'skipped', reason: 'has translation:no' };
	}
	
	// Extract only translations (removes transliteration, text, word-by-word, etc.)
	const translationOnly = extractVersesTranslation(content);
	
	if (!translationOnly || !translationOnly.trim()) {
		console.warn(`⚠ No translations found in: ${filename}`);
		return { status: 'skipped', reason: 'no translations' };
	}
	
	if (debugMode) {
		console.log(`\n========== DEBUG MODE: ${filename} ==========`);
		console.log(translationOnly);
		console.log("===============================================\n");
		return { status: 'debug' };
	}
	
	// Save to output (similar to 03-cache-to-parts-files.js)
	const outputDir = path.join(OUTPUT_FOLDER, baseName);
	await ensureDir(outputDir);
	
	const outPath = path.join(outputDir, '1.md');
	await fs.writeFile(outPath, translationOnly.trim() + '\n', "utf8");
	
	console.log(`✓ Saved translation for: ${filename}`);
	return { status: 'ok' };
}

async function processBatch(files, limit, debugMode) {
	let processedCount = 0;
	let skippedCount = 0;
	
	for (const file of files) {
		if (processedCount >= limit) break;
		
		const result = await processFile(file, { debugMode });
		if (result.status === 'ok' || result.status === 'debug') {
			processedCount += 1;
		} else {
			skippedCount++;
		}
	}
	
	console.log(`\n✓ Processed ${processedCount} file(s). Skipped ${skippedCount}.`);
}

async function run() {
	const args = process.argv.slice(2);
	const debugMode = args.includes("--debug");
	const limitArg = args.find(a => a.startsWith("--limit="));
	const limit = limitArg ? parseInt(limitArg.split('=')[1]) : 1000;
	const targetArg = args.find(a => !a.startsWith("--"));

	if (!targetArg) {
		console.log("Usage: node 10-extract-human-translated-parts.js <filename|all> [--limit=N] [--debug]");
		console.log("");
		console.log("Extract human-translated parts from texts/ua-in/songs to texts/ua-out/parts-fixed-grammar");
		console.log("");
		console.log("Options:");
		console.log("  --debug: print the content and exit without saving");
		console.log("  --limit=N: max files to process when target is 'all' (default: 1000)");
		console.log("");
		console.log("Only processes files WITHOUT 'translation: no' in YAML front matter.");
		return;
	}

	if (targetArg === 'all') {
		const allFiles = (await fs.readdir(INPUT_FOLDER)).filter(f => f.endsWith('.md'));
		await processBatch(allFiles, limit, debugMode);
	} else {
		await processFile(targetArg, { debugMode });
	}
}

run();
