import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import { mergeVersesAndTranslation } from "./song-verses-utils.js";

// Load config
const config = await loadConfig();

// Paths from config
// const PARTS_FIXED_FOLDER = config.outputPartsFixedFolder;
// const PARTS_FIXED_FOLDER = config.outputPartsFixedGrammarFolder;
const PARTS_FIXED_FOLDER = config.outputPartsFixedGrammarGeminiFolder;
const TRANSLIT_FOLDER = config.translitFolder;
const ENGLISH_FOLDER = config.inputFolder;
const OUTPUT_FOLDER = config.outputFolder;

async function loadConfig() {
	const cfg = JSON.parse(await fs.readFile("config.json", "utf8"));
	return cfg;
}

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

// JSON logger factory: writes debug JSON files to cache/json/<songName>/
function makeJsonLogger(songName, enabled = true) {
	if (!songName || typeof songName !== 'string') {
		throw new Error('makeJsonLogger requires a non-empty songName string');
	}
	return function logJson(id, json) {
		if (!enabled) return;
		const folder = path.join('cache', 'json', songName);
		try {
			fsSync.mkdirSync(folder, { recursive: true });
			fsSync.writeFileSync(path.join(folder, `${id}.json`), JSON.stringify(json, null, 2), 'utf8');
		} catch (e) {
			console.error('logJson write failed:', e.message);
		}
	};
}

// Get all song directories from parts-fixed-words folder
async function getAllSongDirs() {
	try {
		const entries = await fs.readdir(PARTS_FIXED_FOLDER, { withFileTypes: true });
		return entries
			.filter(entry => entry.isDirectory())
			.map(entry => entry.name)
			.filter(name => !name.startsWith('.'));
	} catch (err) {
		console.error(`Error reading parts folder: ${err.message}`);
		return [];
	}
}

// Read all translation parts for a song and merge them
async function readTranslationParts(songName) {
	const songDir = path.join(PARTS_FIXED_FOLDER, songName);
	
	try {
		const files = await fs.readdir(songDir);
		const partFiles = files
			.filter(f => f.endsWith('.md'))
			.sort((a, b) => {
				const numA = parseInt(a.replace('.md', ''));
				const numB = parseInt(b.replace('.md', ''));
				return numA - numB;
			});
		
		const parts = [];
		for (const file of partFiles) {
			const content = await readFileSafe(path.join(songDir, file));
			if (content) {
				parts.push(content.trim());
			}
		}
		
		return parts;
	} catch (err) {
		console.error(`Error reading translation parts for ${songName}: ${err.message}`);
		return [];
	}
}

// Process a single song
async function processSong(songName, options = {}) {
	const filename = songName.endsWith('.md') ? songName : `${songName}.md`;
	
	// Read transliteration (verses)
	const translitPath = path.join(TRANSLIT_FOLDER, filename);
	const translit = await readFileSafe(translitPath);
	
	if (!translit) {
		console.error(`⚠ No transliteration found for ${songName}`);
		return 'skipped';
	}
	
	// Read English translation
	const englishPath = path.join(ENGLISH_FOLDER, filename);
	const english = await readFileSafe(englishPath);
	
	if (!english) {
		console.error(`⚠ No English translation found for ${songName}`);
		return 'skipped';
	}
	
	// Read Ukrainian translation parts
	const translationParts = await readTranslationParts(songName);
	
	if (translationParts.length === 0) {
		console.error(`⚠ No translation parts found for ${songName}`);
		return 'skipped';
	}
	
	console.log(`→ Processing ${songName} (${translationParts.length} variant(s))`);
	
	// Create JSON logger (enabled if --debug-json flag is passed)
	const logJson = makeJsonLogger(filename, !!options.debugJson);
	
	// Merge everything using the same function as 01-translate.js
	const output = mergeVersesAndTranslation(
		translit,
		english,
		translationParts,
		{ translation: 'auto', version: 'draft-v8' },
		logJson
	);
	
	// Save output
	await ensureDir(OUTPUT_FOLDER);
	const outputPath = path.join(OUTPUT_FOLDER, filename);
	await fs.writeFile(outputPath, output, "utf8");
	
	console.log(`✓ Generated: ${filename}`);
	return 'success';
}

// Process all songs or a single song
async function run() {
	const args = process.argv.slice(2);
	const targetArg = args.find(a => !a.startsWith('--'));
	const debugJson = args.includes('--debug-json');
	const options = { debugJson };
	
	if (!targetArg) {
		console.log("Usage: node 05-parts-to-out-songs.js <song-name|all> [--debug-json]");
		console.log("  song-name: Name of the song to process (without .md extension)");
		console.log("  all: Process all songs");
		console.log("  --debug-json: Write debug JSON files to cache/json/<song-name>/");
		return;
	}
	
	if (targetArg === "all") {
		const songDirs = await getAllSongDirs();
		console.log(`Found ${songDirs.length} songs in ${PARTS_FIXED_FOLDER}\n`);
		
		let successCount = 0;
		let skippedCount = 0;
		
		for (const songName of songDirs) {
			const result = await processSong(songName, options);
			if (result === 'success') {
				successCount++;
			} else {
				skippedCount++;
			}
		}
		
		console.log(`\nProcessing complete.`);
		console.log(`✓ Success: ${successCount}`);
		console.log(`⊘ Skipped: ${skippedCount}`);
	} else {
		await processSong(targetArg, options);
	}
}

run();
