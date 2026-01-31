import fs from "fs/promises";
import path from "path";

// Basic config
const config = await loadConfig();

// Paths
const INPUT_FOLDER = config.cacheFolder; // read translation caches from root ./cache
const OUTPUT_FOLDER = config.outputPartsFolder;
const VARIANT_SEPARATOR = '\n\n---VARIANT-SEPARATOR---\n\n';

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

// Parse cache files with section headers (same logic as 02-extract-names.js)
async function readCacheFile(cacheFile) {
	const text = await readFileSafe(cacheFile);
	if (!text) return null;

	const sections = {};
	const lines = text.split('\n');
	let current = null;
	let buffer = [];

	for (const line of lines) {
		// Only match section headers with spaces around the title (avoid VARIANT-SEPARATOR)
		const m = line.match(/^---\s+(.+?)\s+---$/);
		if (m) {
			if (current) {
				sections[current] = buffer.join('\n').trim();
			}
			current = m[1];
			buffer = [];
		} else {
			buffer.push(line);
		}
	}
	if (current) sections[current] = buffer.join('\n').trim();
	return sections;
}

async function processFile(filename, { debugMode = false } = {}) {
	const baseName = path.basename(filename).replace(/\.txt$/, '');
	const inputPath = path.join(INPUT_FOLDER, filename);
	const sections = await readCacheFile(inputPath);
	
	if (!sections) {
		console.error(`⚠ Cache not found or unreadable: ${inputPath}`);
		return { status: 'skipped', processed: 0 };
	}

	const rawJoined = sections['OUTPUT'] || '';
	const rawOutputs = rawJoined.includes(VARIANT_SEPARATOR) 
		? rawJoined.split(VARIANT_SEPARATOR) 
		: [rawJoined];

	let processedVariants = 0;

	for (let idx = 0; idx < rawOutputs.length; idx++) {
		const variantId = idx + 1;
		const outputDir = path.join(OUTPUT_FOLDER, baseName);
		const outPath = path.join(outputDir, `${variantId}.md`);

		if (debugMode) {
			console.log(`\n========== DEBUG MODE: ${baseName}/${variantId} ==========`);
			console.log(rawOutputs[idx].trim());
			console.log("===============================================\n");
			continue;
		}

		await ensureDir(outputDir);
		await fs.writeFile(outPath, rawOutputs[idx].trim(), "utf8");
		console.log(`✓ Saved part: ${outPath}`);
		processedVariants += 1;
	}

	return { status: processedVariants > 0 ? 'ok' : 'skipped', processed: processedVariants };
}

async function processBatch(files, limit, debugMode) {
	let processedCount = 0;
	let totalVariants = 0;
	
	for (const file of files) {
		if (processedCount >= limit) break;
		const result = await processFile(file, { debugMode });
		if (result.status === 'ok') {
			processedCount += 1;
			totalVariants += result.processed;
		}
	}
	
	console.log(`\nDone. Processed ${processedCount} file(s), ${totalVariants} variant(s).`);
}

async function run() {
	const args = process.argv.slice(2);
	const debugMode = args.includes("--debug");
	const limitArg = args.find(a => a.startsWith("--limit="));
	const limit = limitArg ? parseInt(limitArg.split('=')[1]) : 10;
	const targetArg = args.find(a => !a.startsWith("--"));

	if (!targetArg) {
		console.log("Usage: node 03-cache-to-parts-files.js <filename|all> [--limit=N] [--debug]");
		console.log("  --debug: print the content and exit");
		console.log("  --limit=N: max files to process when target is 'all'");
		return;
	}

	if (targetArg === 'all') {
		const allFiles = (await fs.readdir(INPUT_FOLDER)).filter(f => f.endsWith('.txt'));
		await processBatch(allFiles, limit, debugMode);
	} else {
		await processFile(targetArg, { debugMode });
	}
}

run();
