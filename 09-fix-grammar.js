import fs from "fs/promises";
import path from "path";
import dotenv from "dotenv";
import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";
import { debugTokens, debugTokensGemini } from "./debug.js";

dotenv.config();

// Command-line arguments
const args = process.argv.slice(2);
const useGemini = args.includes("--gemini");
const debugMode = args.includes("--debug");
const noCacheMode = args.includes("--no-cache");
const limitArg = args.find(a => a.startsWith("--limit="));
const limit = limitArg ? parseInt(limitArg.split('=')[1]) : 10;
const targetArg = args.find(a => !a.startsWith("--"));

// Load config
const config = await loadConfig();

// Initialize AI clients
const openai = useGemini ? null : new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const gemini = useGemini ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;

// Paths
const INPUT_FOLDER = useGemini 
	? (config.outputPartsFixedGrammarFolder || "texts/ua-out/parts-fixed-grammar")
	: config.outputPartsFixedSymbolsFolder;
const OUTPUT_FOLDER = useGemini 
	? (config.outputPartsFixedGrammarGeminiFolder || "texts/ua-out/parts-fixed-grammar-gemini")
	: (config.outputPartsFixedGrammarFolder || "texts/ua-out/parts-fixed-grammar");
const CACHE_FOLDER = useGemini ? "./cache-grammar-gemini" : "./cache-grammar-gpt";
const PROMPT_TEMPLATE_PATH = config.promptGrammar || "prompts/prompt-grammar.txt";
const SECTION_HEADER = (title) => `--- ${title} ---\n`;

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

function getCachePath(filename) {
	return path.join(CACHE_FOLDER, filename + ".txt");
}

async function checkCache(filename) {
	if (noCacheMode) return null;
	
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
		SECTION_HEADER('RULES'),
		data.rules + "\n\n",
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

async function buildRulesSection() {
	const grammarRules = await readFileSafe("rules/grammar_rules.md") || "";
	const ownNames = await readFileSafe("rules/vocabluary/own-names.md") || "";
	const scriptures = await readFileSafe("rules/vocabluary/scriptures.md") || "";
	const terms = await readFileSafe("rules/vocabluary/terms.md") || "";
	
	return {
		grammarRules,
		ownNames,
		scriptures,
		terms
	};
}

async function callGrammarAPI(promptText) {
	const startTime = Date.now();
	const roleFile = "rules/role_fix_grammar.md";
	
	const rolePrompt = await readFileSafe(roleFile);
	if (!rolePrompt) {
		throw new Error(`Role prompt not found at ${roleFile}`);
	}

	const rules = await buildRulesSection();

	let output = "";
	let cost = 0;

	if (useGemini) {
		// Gemini API (new @google/genai)
		const parts = [
			{ text: rules.grammarRules },
			{ text: rules.terms },
			{ text: rules.scriptures },
			{ text: rules.ownNames },
			{ text: promptText }
		];
		
		const response = await gemini.models.generateContent({
			model: config.geminiModel,
			systemInstruction: rolePrompt.trim(),
			contents: [{ role: 'user', parts }],
			generationConfig: {
				temperature: 0.1
			}
		});
		
		output = response.text.trim();
		
		// Gemini token calculation from actual usage
		cost = debugTokensGemini(response, config) || 0;
	} else {
		// OpenAI API
		const messages = [
			{
				role: "system",
				content: rolePrompt.trim()
			}
		];
		
		if (rules.grammarRules) {
			messages.push({
				role: "user",
				content: rules.grammarRules
			});
		}
		if (rules.terms) {
			messages.push({
				role: "user",
				content: rules.terms
			});
		}
		if (rules.scriptures) {
			messages.push({
				role: "user",
				content: rules.scriptures
			});
		}
		if (rules.ownNames) {
			messages.push({
				role: "user",
				content: rules.ownNames
			});
		}
		messages.push({
			role: "user",
			content: promptText
		});
		
		const response = await openai.responses.create({
			model: config.model,
			temperature: 0,	// Should be 0.1?
			input: messages
		});

		cost = debugTokens(response, config) || 0;
		
		if (response.output_text) {
			output = response.output_text.trim();
		} else {
			const fallback = response.output?.[0]?.content?.[0]?.text?.trim();
			output = fallback ?? "";
		}
	}

	const requestTime = ((Date.now() - startTime) / 1000).toFixed(2);

	const rulesText = [rules.grammarRules, rules.terms, rules.scriptures, rules.ownNames].filter(s => s).join('\n\n');
	return { output, requestTime, cost, rolePrompt, rules: rulesText };
}

// Get all song folders
async function getAllSongFolders() {
	const folders = [];
	try {
		const items = await fs.readdir(INPUT_FOLDER);
		for (const item of items) {
			const itemPath = path.join(INPUT_FOLDER, item);
			const stat = await fs.stat(itemPath);
			if (stat.isDirectory()) {
				folders.push(item);
			}
		}
	} catch (error) {
		console.error(`Error reading input folder: ${error.message}`);
	}
	return folders;
}

// Process a single song folder
async function processSongFolder(songId) {
	const songPath = path.join(INPUT_FOLDER, songId);
	
	// Read all .md files in the folder
	let files;
	try {
		files = await fs.readdir(songPath);
	} catch (error) {
		console.error(`⚠ Could not read folder: ${songPath}`);
		return { status: 'skipped', cost: 0, processed: 0 };
	}
	
	const mdFiles = files.filter(f => f.endsWith('.md')).sort();
	if (mdFiles.length === 0) {
		console.error(`⚠ No .md files found in: ${songPath}`);
		return { status: 'skipped', cost: 0, processed: 0 };
	}

	let totalCost = 0;
	let processedParts = 0;

	for (const mdFile of mdFiles) {
		const partName = path.basename(mdFile, '.md');
		const variantName = `${songId}-${partName}`;
		const inputPath = path.join(songPath, mdFile);

		// Check cache
		const cachedOutput = await checkCache(variantName);
		if (cachedOutput !== null) {
			continue;
		}

		// Read the file content
		const content = await readFileSafe(inputPath);
		if (!content) {
			console.error(`⚠ Could not read file: ${inputPath}`);
			continue;
		}

		const promptText = await buildPrompt(content);

		if (debugMode) {
			console.log("\n========== DEBUG MODE: GRAMMAR FIXING PROMPT ==========");
			console.log(promptText);
			console.log("=======================================================\n");
			continue;
		}

		console.log(`→ Fixing grammar: ${variantName}`);
		const result = await callGrammarAPI(promptText);
		const { output, requestTime, cost, rolePrompt, rules } = result;

		// Save to output folder
		await ensureDir(path.join(OUTPUT_FOLDER, songId));
		const outPath = path.join(OUTPUT_FOLDER, songId, mdFile);
		await fs.writeFile(outPath, output, "utf8");

		// Write cache
		await writeCache(variantName, {
			model: useGemini ? (config.geminiModel || "gemini-2.0-flash-exp") : config.model,
			timestamp: new Date().toISOString(),
			requestTime,
			cost,
			rolePrompt,
			rules,
			prompt: promptText,
			output
		});

		console.log(`✓ Fixed grammar: ${outPath} (${requestTime}s, $${cost.toFixed(6)})`);
		totalCost += cost || 0;
		processedParts += 1;
	}

	return { status: processedParts > 0 ? 'ok' : 'skipped', cost: totalCost, processed: processedParts };
}

async function processBatch(songFolders, limit) {
	let processedCount = 0;
	let totalCost = 0;
	for (const songId of songFolders) {
		if (processedCount >= limit) break;
		const result = await processSongFolder(songId);
		if (result.status === 'ok') processedCount += 1;
		if (result.cost) totalCost += result.cost;
	}
	console.log(`\nDone. Processed ${processedCount} song(s).`);
	if (totalCost > 0 && !debugMode) {
		console.log(`🎉 TOTAL ESTIMATED COST: $${totalCost.toFixed(6)}\n`);
	}
}

async function run() {
	if (!targetArg) {
		console.log("Usage: node 09-fix-grammar.js <songId|all> [options]");
		console.log("\nOptions:");
		console.log("  --gemini: Use Gemini API instead of GPT");
		console.log("  --debug: Print the filled prompt and exit");
		console.log("  --no-cache: Skip cache checking and force re-processing");
		console.log("  --limit=N: Max songs to process when target is 'all' (default: 10)");
		console.log("\nExamples:");
		console.log("  node 09-fix-grammar.js aruna-basane-sonara-suraja.md");
		console.log("  node 09-fix-grammar.js all --limit=5");
		console.log("  node 09-fix-grammar.js all --gemini --limit=20");
		console.log("\nEnvironment variables needed:");
		console.log("  OPENAI_API_KEY - for GPT");
		console.log("  GEMINI_API_KEY - for Gemini");
		return;
	}

	console.log(`Using ${useGemini ? 'Gemini' : 'GPT'} API`);
	console.log(`Cache folder: ${CACHE_FOLDER}`);
	console.log(`Input: ${INPUT_FOLDER}`);
	console.log(`Output: ${OUTPUT_FOLDER}\n`);

	if (targetArg === 'all') {
		const allFolders = await getAllSongFolders();
		await processBatch(allFolders, limit);
	} else {
		await processSongFolder(targetArg);
	}
}

run();
