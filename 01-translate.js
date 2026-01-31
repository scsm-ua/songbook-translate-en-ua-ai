import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import dotenv from "dotenv";
import OpenAI from "openai";
import { debugTokens } from "./debug.js";
import { extractVersesTranslation, mergeVersesAndTranslation } from "./song-verses-utils.js";

dotenv.config();

// ============================================================================
// CONFIGURATION
// ============================================================================

const config = await loadConfig();
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
// const TEMPERATURES = [0.6, 1, 1.4];
const TEMPERATURES = [0.4, 0.7, 1.1];
// const TEMPERATURES = [1];

const SECTION_HEADER = (title) => `--- ${title} ---\n`;
const VARIANT_SEPARATOR = '\n\n---VARIANT-SEPARATOR---\n\n';

async function loadConfig() {
  const cfg = JSON.parse(await fs.readFile("config.json", "utf8"));
  validateConfig(cfg);
  return cfg;
}

function validateConfig(cfg) {
  const required = [
    'inputFolder', 'translitFolder', 'outputFolder',
    'role', 'rulesStyle', 'rulesTranslit', 'promptTemplate', 'model', 'cacheFolder'
  ];
  
  for (const field of required) {
    if (!cfg[field]) {
      throw new Error(`Missing required config field: ${field}`);
    }
  }
  
  if (!cfg.pricing || !cfg.pricing[cfg.model]) {
    throw new Error(`Model '${cfg.model}' not found in pricing configuration`);
  }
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
// CACHE MANAGEMENT
// ============================================================================

function getCachePath(filename) {
  return path.join(config.cacheFolder, filename + ".txt");
}

async function checkCache(filename) {
  const cacheFile = getCachePath(filename);
  const cached = await readFileSafe(cacheFile);
  if (cached) {
    console.log(`⊘ Skipping cached: ${filename}`);
    return true;
  }
  return false;
}

async function writeCache(filename, data) {
  await ensureDir(config.cacheFolder);
  const cacheFile = getCachePath(filename);
  
  const cacheText = [
    SECTION_HEADER('CACHE-METADATA'),
    `model: ${data.model}\n`,
    `timestamp: ${data.timestamp}\n`,
    `requestTime: ${data.requestTime}s\n`,
    `temperatures: ${data.temperatures.join(', ')}\n`,
    `cost: ${data.cost}\n\n`,
    SECTION_HEADER('ROLE-PROMPT'),
    data.rolePrompt + "\n\n",
    SECTION_HEADER('STYLE-PROMPT'),
    data.stylePrompt + "\n\n",
    SECTION_HEADER('TRANSLIT-RULES'),
    data.translitRules + "\n\n",
    SECTION_HEADER('FILLED-PROMPT'),
    data.prompt + "\n\n",
    SECTION_HEADER('OUTPUT'),
    data.rawOutput + "\n"
  ];
  
  await fs.writeFile(cacheFile, cacheText.join(''), "utf8");
}

async function readCacheFile(cacheFile) {
  const text = await readFileSafe(cacheFile);
  if (!text) return null;

  const sections = {};
  const lines = text.split('\n');
  let current = null;
  let buffer = [];

  for (const line of lines) {
    // Only match section headers with spaces around the title (not VARIANT-SEPARATOR)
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

// Simple JSON logger: write `id.json` into `cache/json` folder.
// JSON logger factory (decorator): returns a function `logJson(id, json)` that
// writes into `cache/json/<baseName>/` synchronously.
function makeJsonLogger(baseName, enabled = true) {
  if (!baseName || typeof baseName !== 'string') {
    throw new Error('makeJsonLogger requires a non-empty baseName string');
  }
  return function logJson(id, json) {
    if (!enabled) return;
    const folder = path.join(config.cacheFolder, 'json', baseName);
    try {
      // Synchronous directory creation and file write
      fsSync.mkdirSync(folder, { recursive: true });
      fsSync.writeFileSync(path.join(folder, `${id}.json`), JSON.stringify(json, null, 2), 'utf8');
    } catch (e) {
      console.error('logJson write failed:', e.message);
    }
  };
}

// Process a cache file: extract raw API outputs, run the normal post-processing pipeline,
// save the processed output to the output folder and return true on success.
async function processCachedFile(cachePath, mode, options = {}) {
  const sections = await readCacheFile(cachePath);
  if (!sections) return false;

  const rawJoined = sections['OUTPUT'] || '';
  const rawOutputs = rawJoined.includes(VARIANT_SEPARATOR) ? rawJoined.split(VARIANT_SEPARATOR) : [rawJoined];

  const baseName = path.basename(cachePath).replace(/\.txt$/, '');

  const translit = await loadTransliteration(baseName);
  const inputText = await loadInputTexts(baseName);

  // per-song logger using factory
  const perSongLog = makeJsonLogger(baseName, !!options.debugJson);

  const output = processOutputByMode(translit, inputText, rawOutputs, mode, perSongLog);
  await saveOutput(baseName, output);

  console.log(`✓ Restored output from cache for: ${baseName}`);
  return true;
}

// ============================================================================
// INPUT PREPARATION
// ============================================================================

async function loadInputTexts(filename) {
  const inputPath = path.join(config.inputFolder, filename);
  const content = await readFileSafe(inputPath);
  
  if (!content) {
    return "";
  }
  
  return content.trim();
}

async function loadTransliteration(filename) {
  return await readFileSafe(path.join(config.translitFolder, filename));
}

function checkTranslationEnabled(translit) {
  return translit.includes("translation: 'no'") || translit.includes('translation: "no"');
}

function prepareInputTextForMode(translit, mode) {
  if (mode === 'verses-only') {
    // Extract only verse structure for translation
    return extractVersesTranslation(translit);
  }
  // Default 'full' mode - return as is
  return translit;
}

async function buildPromptMessages(inputText, translit, mode) {
  const rolePrompt = await readFileSafe(config.role);
  const stylePrompt = await readFileSafe(config.rulesStyle);
  const translitRules = await readFileSafe(config.rulesTranslit);
  const templateKey = mode === 'verses-only' ? 'promptTemplateV2' : 'promptTemplate';
  let promptTemplate = await readFileSafe(config[templateKey] || config.promptTemplate);

  inputText = prepareInputTextForMode(inputText, mode);

  const prompt = promptTemplate
    .replace("{{INPUT_TEXT}}", inputText.trim())
    .replace("{{TRANSLIT}}", translit.trim());

  return {
    rolePrompt,
    stylePrompt,
    translitRules,
    prompt
  };
}

// ============================================================================
// OUTPUT PROCESSING
// ============================================================================

function cleanOutput(rawOutput) {
  return rawOutput
    .split('\n')
    .filter(line => !/^---\s*TRANSLITERATION\s+(BEGIN|END)\s*---$/i.test(line.trim()))
    .join('\n')
    .trimEnd() + '\n';
}

function processOutputByMode(originalTranslit, inputText, rawOutputs, mode, logJson) {
  const cleanedOutputs = rawOutputs.map(output => cleanOutput(output));

  if (mode === 'verses-only') {
    // Merge translated verses with original transliteration
    return mergeVersesAndTranslation(originalTranslit, inputText, cleanedOutputs, {translation: 'auto', version: 'draft-v6'}, logJson);
  }

  // Default 'full' mode - return first cleaned output
  return cleanedOutputs[0];
}

async function saveOutput(filename, output) {
  await ensureDir(config.outputFolder);
  await fs.writeFile(path.join(config.outputFolder, filename), output, "utf8");
}

// ============================================================================
// DEBUG MODE
// ============================================================================

async function runDebugMode(filename, messages) {
  console.log("\n========== DEBUG MODE: FULL PROMPT ==========\n");
  console.log(`Model: ${config.model}\n`);
  console.log("--- ROLE (SYSTEM) ---\n");
  console.log(messages.rolePrompt);
  console.log("\n--- STYLE RULES ---\n");
  console.log(messages.stylePrompt);
  console.log("\n--- TRANSLITERATION RULES ---\n");
  console.log(messages.translitRules);
  console.log("\n--- TRANSLATION PROMPT ---\n");
  console.log(messages.prompt);
  
  const previousResult = await readFileSafe(path.join(config.outputFolder, filename));
  if (previousResult) {
    console.log("\n--- PREVIOUS RESULT (from output folder) ---\n");
    console.log(previousResult);
  }
  
  console.log("\n============================================\n");
}

// ============================================================================
// API REQUEST
// ============================================================================

async function callTranslationAPI(messages, temperature = 1.0) {
  const startTime = Date.now();
  
  try {
    const response = await openai.responses.create({
      model: config.model,
      temperature: temperature,
      input: [
        {
          role: "system",
          content: messages.rolePrompt
        },
        {
          role: "user",
          content: messages.stylePrompt
        },
        {
          role: "user",
          content: messages.translitRules
        },
        {
          role: "user",
          content: messages.prompt
        }
      ]
    });
    
    const requestTime = ((Date.now() - startTime) / 1000).toFixed(2);
    const cost = debugTokens(response, config) || 0;
    const output = response.output_text;
    
    return { output, requestTime, cost };
  } catch (error) {
    console.error(`✗ API Error:`, error.message);
    throw error;
  }
}

async function callMultipleTranslations(messages) {
  const results = [];
  let totalCost = 0;
  let totalTime = 0;
  const n = TEMPERATURES.length;
  
  for (let i = 0; i < n; i++) {
    console.log(`  → Variant ${i + 1}/${n} (temperature: ${TEMPERATURES[i]})...`);
    const result = await callTranslationAPI(messages, TEMPERATURES[i]);
    results.push(result.output);
    totalCost += result.cost;
    totalTime += parseFloat(result.requestTime);
  }
  
  return {
    outputs: results,
    requestTime: totalTime.toFixed(2),
    cost: totalCost,
    temperatures: TEMPERATURES.slice(0, n)
  };
}

// ============================================================================
// MAIN TRANSLATION LOGIC
// ============================================================================

async function translateFile(filename, useCache = true, debugMode = false, mode = 'full', options = {}) {
  // Only trigger cache-restore when the literal filename ends with `.md.txt`.
  if (typeof filename === 'string' && filename.endsWith('.md.txt')) {
    const cacheFilePath = path.join(config.cacheFolder, filename);
    if (await readFileSafe(cacheFilePath)) {
      console.log(`⊘ Loading from cache: ${cacheFilePath}`);
      const ok = await processCachedFile(cacheFilePath, mode, options);
      if (!ok) {
        console.error(`⚠ Failed to process cache: ${cacheFilePath}`);
        return 'skipped';
      }
      return { status: 'from-cache', cost: 0 };
    }
  }

  // Check cache (normal flow)
  if (useCache && await checkCache(filename)) {
    return 'cached';
  }

  // Load input texts
  const inputText = await loadInputTexts(filename);
  if (!inputText) {
    console.error(`⚠ No input file found for ${filename} in any source folder`);
    return 'skipped';
  }

  // Load transliteration
  const translit = await loadTransliteration(filename);
  if (!translit) {
    console.error(`⚠ No transliteration file found for ${filename}`);
    return 'skipped';
  }

  // Check if translation is enabled
  if (!checkTranslationEnabled(translit)) {
    console.log(`⊘ Skipping ${filename}: missing translation: 'no' in YAML`);
    return 'skipped';
  }

  // Build prompt messages
  const messages = await buildPromptMessages(inputText, translit, mode);

  // Debug mode - print prompt and exit
  if (debugMode) {
    await runDebugMode(filename, messages);
    return 'debug';
  }

  // Call API
  console.log(`→ Sending request: ${filename} [mode: ${mode}]`);
  
  let rawOutputs, requestTime, cost, temperatures, result;
  if (mode === 'verses-only') {
    result = await callMultipleTranslations(messages);
    rawOutputs = result.outputs;
    temperatures = result.temperatures;
  } else {
    result = await callTranslationAPI(messages);
    rawOutputs = [result.output];
    temperatures = [1.0];
  }
  requestTime = result.requestTime;
  cost = result.cost;

  // Process output based on mode
  // per-song logger for debug JSONs: write into cache/json/<baseName>/*.json
  const perSongLog = makeJsonLogger(filename, !!options.debugJson);

  const output = processOutputByMode(translit, inputText, rawOutputs, mode, perSongLog);
  await saveOutput(filename, output);

  // Save cache
  await writeCache(filename, {
    model: config.model,
    timestamp: new Date().toISOString(),
    requestTime,
    cost,
    temperatures,
    rolePrompt: messages.rolePrompt,
    stylePrompt: messages.stylePrompt,
    translitRules: messages.translitRules,
    prompt: messages.prompt,
    rawOutput: rawOutputs.join(VARIANT_SEPARATOR),
    output
  });

  console.log(`✓ Translated: ${filename} (${requestTime}s)`);
  return { status: 'translated', cost };
}

// ============================================================================
// CLI RUNNER
// ============================================================================

async function processBatch(files, limit, debugMode, mode, options = {}) {
  console.log(`Found ${files.length} .md files in ${config.translitFolder}. Will translate up to ${limit} non-cached files. [mode: ${mode}]`);

  let translatedCount = 0;
  let totalCost = 0;

  for (const filename of files) {
    if (translatedCount >= limit) break;
    
    const result = await translateFile(filename, true, debugMode, mode, options);
    
    if (result?.status === 'translated') {
      translatedCount += 1;
      totalCost += result.cost || 0;
    }
  }

  console.log(`\nProcessing complete. Translated: ${translatedCount} files (limit: ${limit}).`);
  
  if (!debugMode && totalCost > 0) {
    console.log(`🎉 TOTAL ESTIMATED COST FOR THIS RUN: $${totalCost.toFixed(6)}\n`);
  }
}

async function processSingleFile(filename, debugMode, mode, options = {}) {
  const result = await translateFile(filename, false, debugMode, mode, options);
  
  if (!debugMode && result?.cost > 0) {
    console.log(`\n🎉 ESTIMATED COST: $${result.cost.toFixed(6)}\n`);
  }
}

async function run() {
  const args = process.argv.slice(2);
  const debugMode = args.includes('--debug');
  const limitArg = args.find(a => a.startsWith('--limit='));
  const limit = limitArg ? parseInt(limitArg.split('=')[1]) : 10;
  const modeArg = args.find(a => a.startsWith('--mode='));
  const mode = modeArg ? modeArg.split('=')[1] : 'verses-only';
  const targetArg = args.find(a => !a.startsWith('--'));

  if (!targetArg) {
    console.log("Usage: node translate.js <filename|all> [--debug] [--limit=N] [--mode=full|verses-only] [--debug-json]");
    console.log("  --debug: Print full prompt without making API request");
    console.log("  --limit=N: Maximum number of files to process in batch mode (default: 10)");
    console.log("  --mode=MODE: Translation mode (default: full)");
    console.log("    full: Translate complete text with transliteration");
    console.log("    verses-only: Extract verses, translate, then merge back");
    console.log("  --debug-json: Write debug JSON files to cache/json/<song-id>/");
    return;
  }

  if (!['full', 'verses-only'].includes(mode)) {
    console.error(`Invalid mode: ${mode}. Use 'full' or 'verses-only'`);
    return;
  }

  await ensureDir(config.cacheFolder);

  const debugJson = args.includes('--debug-json');
  const options = { debugJson };

  if (targetArg === "all") {
    const allFiles = await fs.readdir(config.translitFolder);
    const mdFiles = allFiles.filter(f => f.endsWith('.md'));
    await processBatch(mdFiles, limit, debugMode, mode, options);
  } else {
    await processSingleFile(targetArg, debugMode, mode, options);
  }
}

run();
