import fs from "fs/promises";
import path from "path";

// Load config
const config = await loadConfig();

// Paths from config
const DICT_FILE = config.fixWordsDictFile;
const INPUT_FOLDER = config.outputPartsFolder;
const OUTPUT_FOLDER = config.outputPartsFixedFolder;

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

// Parse dictionary file: "incorrect phrase - fixed phrase"
async function loadDictionary() {
	const content = await readFileSafe(DICT_FILE);
	if (!content) {
		throw new Error(`Dictionary file not found: ${DICT_FILE}`);
	}

	const dict = [];
	const lines = content.split('\n');
	const incorrectSet = new Map(); // Track line numbers for duplicates
	
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		
		const parts = trimmed.split(/\s+-\s+/);
		if (parts.length === 2) {
			const incorrect = parts[0].trim();
			const correct = parts[1].trim();
			
			// Check for duplicates
			if (incorrectSet.has(incorrect)) {
				incorrectSet.get(incorrect).push(i + 1);
			} else {
				incorrectSet.set(incorrect, [i + 1]);
			}
			
			dict.push({
				incorrect,
				correct,
				count: 0
			});
		}
	}
	
	// Check for duplicate incorrect phrases
	const duplicates = Array.from(incorrectSet.entries()).filter(([_, lineNums]) => lineNums.length > 1);
	
	if (duplicates.length > 0) {
		console.error("\n❌ ERROR: Duplicate 'incorrect' phrases found in dictionary:\n");
		for (const [phrase, lineNums] of duplicates) {
			console.error(`  "${phrase}" appears on lines: ${lineNums.join(', ')}`);
		}
		console.error("\nPlease remove duplicates before continuing.\n");
		process.exit(1);
	}
	
	console.log(`✓ Loaded ${dict.length} dictionary entries (all unique)`);
	return dict;
}

// Apply dictionary replacements to text and track usage
function applyDictionary(text, dict) {
	let result = text;
	let replacements = 0;
	
	// Sort by length of incorrect phrase (longest first) to ensure longer phrases are replaced before shorter ones
	const sortedDict = [...dict].sort((a, b) => b.incorrect.length - a.incorrect.length);
	
	for (const entry of sortedDict) {
		// Use Unicode-aware word boundaries for Cyrillic text
		// (?<![А-Яа-яІіЇїЄєҐґA-Za-z0-9]) - not preceded by a letter/digit
		// (?![А-Яа-яІіЇїЄєҐґA-Za-z0-9]) - not followed by a letter/digit
		const pattern = `(?<![А-Яа-яІіЇїЄєҐґA-Za-z0-9])${escapeRegex(entry.incorrect)}(?![А-Яа-яІіЏїЄєҐґA-Za-z0-9])`;
		const regex = new RegExp(pattern, 'gu');
		const matches = (result.match(regex) || []).length;
		
		if (matches > 0) {
			result = result.replace(regex, entry.correct);
			entry.count += matches;
			replacements += matches;
		}
	}
	
	return { result, replacements };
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
async function processFile(file, dict, { dryRun = false } = {}) {
	const content = await readFileSafe(file.inputPath);
	if (!content) {
		console.error(`⚠ Could not read: ${file.inputPath}`);
		return { status: 'error', replacements: 0 };
	}

	const { result, replacements } = applyDictionary(content, dict);

	if (!dryRun) {
		await ensureDir(path.dirname(file.outputPath));
		await fs.writeFile(file.outputPath, result, "utf8");
	}

	if (replacements > 0) {
		console.log(`✓ ${file.songId}/${file.filename}: ${replacements} replacement(s)`);
	}

	return { status: 'ok', replacements };
}

// Process all files in batch
async function processBatch(files, dict, { dryRun = false } = {}) {
	let totalReplacements = 0;
	let processedCount = 0;

	for (const file of files) {
		const result = await processFile(file, dict, { dryRun });
		if (result.status === 'ok') {
			processedCount += 1;
			totalReplacements += result.replacements;
		}
	}

	return { processedCount, totalReplacements };
}

// Print dictionary usage statistics
function printDictionaryStats(dict) {
	console.log("\n========== DICTIONARY USAGE STATISTICS ==========");
	
	const used = dict.filter(e => e.count > 0).sort((a, b) => b.count - a.count);
	const unused = dict.filter(e => e.count === 0);

	if (used.length > 0) {
		console.log(`\n✓ Used entries (${used.length}):\n`);
		for (const entry of used) {
			console.log(`  [${entry.count}x] "${entry.incorrect}" → "${entry.correct}"`);
		}
	}

	if (unused.length > 0) {
		console.log(`\n⊘ Unused entries (${unused.length}):\n`);
		for (const entry of unused) {
			console.log(`  "${entry.incorrect}" → "${entry.correct}"`);
		}
	}

	console.log("\n=================================================\n");
}

// Process single file by song ID and filename
async function processSingleFile(songId, filename, dict, { dryRun = false } = {}) {
	const file = {
		songId,
		filename,
		inputPath: path.join(INPUT_FOLDER, songId, filename),
		outputPath: path.join(OUTPUT_FOLDER, songId, filename)
	};

	const result = await processFile(file, dict, { dryRun });
	
	if (result.replacements === 0) {
		console.log(`✓ ${songId}/${filename}: No replacements needed`);
	}

	return result;
}

async function run() {
	const args = process.argv.slice(2);
	const dryRun = args.includes("--dry-run");
	const targetArg = args.find(a => !a.startsWith("--"));

	if (!targetArg) {
		console.log("Usage: node 04-fix-words.js <all|songId/filename> [--no-scan] [--dry-run]");
		console.log("\nOptions:");
		console.log("  --dry-run: Process files but don't write output");
		console.log("\nExamples:");
		console.log("  node 04-fix-words.js all                                  # scan + write output");
		console.log("  node 04-fix-words.js aruna-basane-sonara-suraja/1.md      # single file with scan");
		console.log("  node 04-fix-words.js aruna-basane-sonara-suraja/1.md --no-scan  # no stats");
		return;
	}

	// Load dictionary
	const dict = await loadDictionary();

	if (targetArg === "all") {
		// Process all files
		const files = await getAllPartFiles();
		console.log(`Found ${files.length} files to process\n`);

		const { processedCount, totalReplacements } = await processBatch(files, dict, { dryRun: dryRun });

		console.log(`\n✓ Processed ${processedCount} file(s), ${totalReplacements} total replacement(s)`);

        printDictionaryStats(dict);
	} else {
		// Process single file: format should be "songId/filename"
		const parts = targetArg.split('/');
		if (parts.length !== 2) {
			console.error("Error: Single file format should be 'songId/filename.md'");
			console.error("Example: aruna-basane-sonara-suraja/1.md");
			return;
		}

		const [songId, filename] = parts;
		await processSingleFile(songId, filename, dict, { dryRun });

        printDictionaryStats(dict);
	}
}

run();
