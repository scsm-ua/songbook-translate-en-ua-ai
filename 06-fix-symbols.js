import fs from "fs/promises";
import path from "path";

// Load config
const config = await loadConfig();

// Paths from config
const INPUT_FOLDER = config.outputPartsFixedFolder;
const OUTPUT_FOLDER = config.outputPartsFixedSymbolsFolder;

// Symbol replacement dictionary
const SYMBOL_DICT = [
	{ from: "’", to: "ʼ", name: "apostrophe" },      // Wrong apostrophe (U+2019) to correct Ukrainian apostrophe (U+02BC)
	{ from: "a", to: "а", name: "latin-a" },         // Latin 'a' to Cyrillic 'а'
	{ from: "‑", to: "-", name: "special-dash" },    // Special dash to regular hyphen-minus
];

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

// Apply symbol replacements to text and track usage
function applySymbolReplacements(text, dict) {
	let result = text;
	const stats = dict.map(entry => ({ ...entry, count: 0 }));
	
	for (let i = 0; i < dict.length; i++) {
		const entry = dict[i];
		const regex = new RegExp(escapeRegex(entry.from), 'g');
		const matches = (result.match(regex) || []).length;
		
		if (matches > 0) {
			result = result.replace(regex, entry.to);
			stats[i].count += matches;
		}
	}
	
	const totalReplacements = stats.reduce((sum, s) => sum + s.count, 0);
	return { result, stats, totalReplacements };
}

// Escape special regex characters
function escapeRegex(str) {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Get all .md files from parts folders
async function getAllPartFiles() {
	const files = [];
	
	try {
		const songDirs = await fs.readdir(INPUT_FOLDER);
		
		for (const songDir of songDirs) {
			const songPath = path.join(INPUT_FOLDER, songDir);
			const stat = await fs.stat(songPath);
			
			if (stat.isDirectory()) {
				const partFiles = await fs.readdir(songPath);
				
				for (const partFile of partFiles) {
					if (partFile.endsWith('.md')) {
						files.push({
							songId: songDir,
							filename: partFile,
							inputPath: path.join(songPath, partFile),
							outputPath: path.join(OUTPUT_FOLDER, songDir, partFile)
						});
					}
				}
			}
		}
	} catch (error) {
		console.error(`Error reading input folder: ${error.message}`);
	}
	
	return files;
}

// Process a single file
async function processFile(file, { dryRun = false } = {}) {
	const content = await readFileSafe(file.inputPath);
	if (!content) {
		console.error(`⚠ Could not read: ${file.inputPath}`);
		return { status: 'error', stats: [], totalReplacements: 0 };
	}

	const { result, stats, totalReplacements } = applySymbolReplacements(content, SYMBOL_DICT);

	if (!dryRun) {
		await ensureDir(path.dirname(file.outputPath));
		await fs.writeFile(file.outputPath, result, "utf8");
	}

	if (totalReplacements > 0) {
		const details = stats
			.filter(s => s.count > 0)
			.map(s => `${s.name}:${s.count}`)
			.join(', ');
		console.log(`✓ ${file.songId}/${file.filename}: ${totalReplacements} replacement(s) [${details}]`);
	}

	return { status: 'ok', stats, totalReplacements };
}

// Process all files in batch
async function processBatch(files, { dryRun = false } = {}) {
	let totalReplacements = 0;
	let processedCount = 0;
	const globalStats = SYMBOL_DICT.map(entry => ({ ...entry, count: 0 }));

	for (const file of files) {
		const result = await processFile(file, { dryRun });
		if (result.status === 'ok') {
			processedCount += 1;
			totalReplacements += result.totalReplacements;
			
			// Aggregate stats
			result.stats.forEach((stat, i) => {
				globalStats[i].count += stat.count;
			});
		}
	}

	return { processedCount, totalReplacements, globalStats };
}

// Print symbol replacement statistics
function printSymbolStats(stats) {
	console.log("\n========== SYMBOL REPLACEMENT STATISTICS ==========");
	
	const used = stats.filter(s => s.count > 0);
	const unused = stats.filter(s => s.count === 0);

	if (used.length > 0) {
		console.log(`\n✓ Replaced symbols:\n`);
		for (const stat of used) {
			console.log(`  [${stat.count}x] "${stat.from}" → "${stat.to}" (${stat.name})`);
		}
	}

	if (unused.length > 0) {
		console.log(`\n⊘ No replacements needed for:\n`);
		for (const stat of unused) {
			console.log(`  "${stat.from}" → "${stat.to}" (${stat.name})`);
		}
	}

	console.log("\n==================================================\n");
}

// Process single file by song ID and filename
async function processSingleFile(songId, filename, { dryRun = false } = {}) {
	const file = {
		songId,
		filename,
		inputPath: path.join(INPUT_FOLDER, songId, filename),
		outputPath: path.join(OUTPUT_FOLDER, songId, filename)
	};

	const result = await processFile(file, { dryRun });
	
	if (result.totalReplacements === 0) {
		console.log(`✓ ${songId}/${filename}: No replacements needed`);
	}

	return result;
}

async function run() {
	const args = process.argv.slice(2);
	const dryRun = args.includes("--dry-run");
	const targetArg = args.find(a => !a.startsWith("--"));

	if (!targetArg) {
		console.log("Usage: node 06-fix-symbols.js <all|songId/filename> [--dry-run]");
		console.log("\nOptions:");
		console.log("  --dry-run: Process files but don't write output");
		console.log("\nSymbol replacements:");
		SYMBOL_DICT.forEach(entry => {
			console.log(`  "${entry.from}" → "${entry.to}" (${entry.name})`);
		});
		console.log("\nExamples:");
		console.log("  node 06-fix-symbols.js all                                  # process all files");
		console.log("  node 06-fix-symbols.js aruna-basane-sonara-suraja/1.md      # single file");
		console.log("  node 06-fix-symbols.js all --dry-run                        # dry run");
		return;
	}

	console.log(`Input folder:  ${INPUT_FOLDER}`);
	console.log(`Output folder: ${OUTPUT_FOLDER}\n`);

	if (targetArg === "all") {
		// Process all files
		const files = await getAllPartFiles();
		console.log(`Found ${files.length} files to process\n`);

		const { processedCount, totalReplacements, globalStats } = await processBatch(files, { dryRun });

		console.log(`\n✓ Processed ${processedCount} file(s), ${totalReplacements} total replacement(s)`);

		printSymbolStats(globalStats);
	} else {
		// Process single file: format should be "songId/filename"
		const parts = targetArg.split('/');
		if (parts.length !== 2) {
			console.error("Error: Single file format should be 'songId/filename.md'");
			console.error("Example: aruna-basane-sonara-suraja/1.md");
			return;
		}

		const [songId, filename] = parts;
		const result = await processSingleFile(songId, filename, { dryRun });

		printSymbolStats(result.stats);
	}
}

run();
