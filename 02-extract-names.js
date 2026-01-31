import fs from "fs/promises";
import path from "path";
import dotenv from "dotenv";
import OpenAI from "openai";
import { debugTokens } from "./debug.js";

dotenv.config();

// Basic config + OpenAI client
const config = await loadConfig();
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Paths specific to this extractor (configurable with fallbacks)
const INPUT_FOLDER = config.cacheFolder; // read translation caches from root ./cache
const OUTPUT_FOLDER = config.extractNamesOutputFolder;
const SONGS_OUTPUT_FOLDER = path.join(OUTPUT_FOLDER, 'songs');
const CACHE_FOLDER = config.extractNamesCacheFolder;
const PROMPT_TEMPLATE_PATH = config.promptExtractNames;
const SECTION_HEADER = (title) => `--- ${title} ---\n`;
const VARIANT_SEPARATOR = '\n\n---VARIANT-SEPARATOR---\n\n';

async function loadConfig() {
	const cfg = JSON.parse(await fs.readFile("config.json", "utf8"));
	if (!cfg.model) throw new Error("Missing required config field: model");
	if (!cfg.pricing || !cfg.pricing[cfg.model]) {
		throw new Error(`Model '${cfg.model}' not found in pricing configuration`);
	}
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

// Parse cache files with section headers similar to translate.js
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

function getCachePath(filename) {
	return path.join(CACHE_FOLDER, filename + ".txt");
}

async function checkCache(filename) {
	const cacheFile = getCachePath(filename);
	const cached = await readFileSafe(cacheFile);
	if (cached) {
		console.log(`⊘ Skipping cached: ${filename}`);
		return cached.split('--- OUTPUT ---')[1]?.trim();
	}
	return null;
}

async function writeCache(filename, data) {
	await ensureDir(CACHE_FOLDER);
	const cacheFile = getCachePath(filename);
	
	const cacheText = [
		SECTION_HEADER('CACHE-METADATA'),
		`model: ${data.model}\n`,
		`timestamp: ${data.timestamp}\n`,
		`requestTime: ${data.requestTime}s\n`,
		`cost: ${data.cost}\n\n`,
		SECTION_HEADER('ROLE-PROMPT'),
		data.rolePrompt + "\n\n",
		SECTION_HEADER('FILLED-PROMPT'),
		data.prompt + "\n\n",
		SECTION_HEADER('OUTPUT'),
		data.output + "\n"
	];
	
	await fs.writeFile(cacheFile, cacheText.join(''), "utf8");
}

async function buildPrompt(text) {
	const template = await readFileSafe(PROMPT_TEMPLATE_PATH);
	if (!template) {
		throw new Error(`Prompt template not found at ${PROMPT_TEMPLATE_PATH}`);
	}
	return template.replace("{{TEXT}}", text.trim());
}

async function callExtractionAPI(promptText) {
	const startTime = Date.now();
	const rolePrompt = await readFileSafe(config.roleExtractNames);
	if (!rolePrompt) {
		throw new Error(`Role prompt not found at ${config.roleExtractNames}`);
	}

	const response = await openai.responses.create({
		model: config.model,
		temperature: 0,
		input: [
			{
                role: "system",
                content: rolePrompt.trim()
            },
			{
                role: "user",
                content: promptText
            }
		]
	});

	const requestTime = ((Date.now() - startTime) / 1000).toFixed(2);
	const cost = debugTokens(response, config) || 0;

	// Responses API returns output_text for convenience.
	let output = "";
	if (response.output_text) output = response.output_text.trim();
	else {
		const fallback = response.output?.[0]?.content?.[0]?.text?.trim();
		output = fallback ?? "";
	}

	return { output, requestTime, cost, rolePrompt };
}

async function processFile(filename, { debugMode = false, useCache = true } = {}) {
	const baseName = path.basename(filename).replace(/\.txt$/, '');
	const inputPath = path.join(INPUT_FOLDER, filename);
	const sections = await readCacheFile(inputPath);
	if (!sections) {
		console.error(`⚠ Cache not found or unreadable: ${inputPath}`);
		return { status: 'skipped', cost: 0, processed: 0 };
	}

	const rawJoined = sections['OUTPUT'] || '';
	const rawOutputs = rawJoined.includes(VARIANT_SEPARATOR) ? rawJoined.split(VARIANT_SEPARATOR) : [rawJoined];

	let totalCost = 0;
	let processedVariants = 0;

	for (let idx = 0; idx < rawOutputs.length; idx++) {
		const variantId = idx + 1;
		const variantName = `${baseName}-${variantId}`;

		// Check per-variant cache
		if (useCache) {
			const cachedOutput = await checkCache(variantName);
			if (cachedOutput || cachedOutput === '') {
				await ensureDir(SONGS_OUTPUT_FOLDER);
				const outPath = path.join(SONGS_OUTPUT_FOLDER, `${variantName}.txt`);
				await fs.writeFile(outPath, cachedOutput, "utf8");
				continue;
			}
		}

		const promptText = await buildPrompt(rawOutputs[idx].trim());

		if (debugMode) {
			console.log("\n========== DEBUG MODE: EXTRACTION PROMPT ==========");
			console.log(promptText);
			console.log("===============================================\n");
			continue;
		}

		console.log(`→ Extracting names: ${variantName}`);
		const result = await callExtractionAPI(promptText);
		const { output, requestTime, cost, rolePrompt } = result;

		// Save to songs subfolder
		await ensureDir(SONGS_OUTPUT_FOLDER);
		const outPath = path.join(SONGS_OUTPUT_FOLDER, `${variantName}.txt`);
		await fs.writeFile(outPath, output, "utf8");

		// Write per-variant cache
		await writeCache(variantName, {
			model: config.model,
			timestamp: new Date().toISOString(),
			requestTime,
			cost,
			rolePrompt,
			prompt: promptText,
			output
		});

		console.log(`✓ Saved names to: ${outPath} (${requestTime}s)`);
		totalCost += cost || 0;
		processedVariants += 1;
	}

	return { status: processedVariants > 0 ? 'ok' : 'skipped', cost: totalCost, processed: processedVariants };
}

async function aggregateAllWords() {
	await ensureDir(SONGS_OUTPUT_FOLDER);
	const files = await fs.readdir(SONGS_OUTPUT_FOLDER);
	const txtFiles = files.filter(f => f.endsWith('.txt'));
	
	const allWords = new Set();
	for (const file of txtFiles) {
		const content = await readFileSafe(path.join(SONGS_OUTPUT_FOLDER, file));
		if (content) {
			const lines = content.split('\n').map(w => w.trim()).filter(w => w);
			for (const line of lines) {
				const matches = line.match(/\*([^*]+)\*/g);
				if (matches) {
					matches.forEach(match => {
						const word = match.replace(/\*/g, '').trim();
						if (word) allWords.add(word);
					});
				} else {
					allWords.add(line);
				}
			}
		}
	}
	
	const sorted = Array.from(allWords).sort();
	const outputPath = path.join(OUTPUT_FOLDER, 'all.txt');
	await fs.writeFile(outputPath, sorted.join('\n'), 'utf8');
	
	console.log(`✓ Aggregated ${sorted.length} unique words to: ${outputPath}`);
}

async function processBatch(files, limit, debugMode) {
	let processedCount = 0;
	let totalCost = 0;
	for (const file of files) {
		if (processedCount >= limit) break;
		const result = await processFile(file, { debugMode });
		if (result.status === 'ok') processedCount += 1;
		if (result.cost) totalCost += result.cost;
	}
	console.log(`\nDone. Processed ${processedCount} file(s).`);
	if (totalCost > 0 && !debugMode) {
		console.log(`🎉 TOTAL ESTIMATED COST: $${totalCost.toFixed(6)}\n`);
	}
	
	// Aggregate all words after batch processing
	console.log(`→ Aggregating all extracted words...`);
	await aggregateAllWords();
}

async function run() {
	const args = process.argv.slice(2);
	const debugMode = args.includes("--debug");
	const aggregateMode = args.includes("--aggregate");
	const limitArg = args.find(a => a.startsWith("--limit="));
	const limit = limitArg ? parseInt(limitArg.split('=')[1]) : 10;
	const targetArg = args.find(a => !a.startsWith("--"));

	if (!targetArg) {
		console.log("Usage: node extract-names.js <filename|all> [--limit=N] [--debug]");
		console.log("  --debug: print the filled prompt and exit");
		console.log("  --limit=N: max files to process when target is 'all'");
		return;
	}

	if (targetArg === 'all') {
		const allFiles = (await fs.readdir(INPUT_FOLDER)).filter(f => f.endsWith('.txt'));
		await processBatch(allFiles, limit, debugMode);
	} else {
		await processFile(targetArg, { debugMode, useCache: false });
	}

	if (aggregateMode) {
		// Aggregate all words after batch processing
		console.log(`→ Aggregating all extracted words...`);
		await aggregateAllWords();
	}
}

run();
