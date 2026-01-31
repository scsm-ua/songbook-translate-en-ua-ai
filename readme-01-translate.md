# AI Translation Tool

AI-powered translation tool for spiritual texts (bhajans) from English to Ukrainian using OpenAI API.

## Features

- 🎯 **Single input source** - Reads source text from configured input folder
- 💾 **Smart caching** - Saves API costs by caching completed translations
- 💰 **Cost tracking** - Displays token usage and estimated costs
- 📝 **Transliteration support** - Uses Ukrainian transliteration as reference
- 🎨 **Customizable rules** - Layered prompting with system and user rules
- 📦 **Batch processing** - Translate single files or entire folders
- 🎵 **Multiple translation modes** - Full text or verses-only translation
- 🔥 **Multiple variants** - Generates multiple translation variants with different temperatures (verses-only mode)
- 🔄 **Cache restoration** - Can restore and reprocess cached translations with different modes
- 🐛 **Debug JSON output** - Optional JSON debugging files for verse extraction and merging

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure OpenAI API Key

Copy the example environment file and add your OpenAI API key:

```bash
cp .env.example .env
```

Edit `.env` and add your API key:
```
OPENAI_API_KEY=sk-...
```

Get your API key from: https://platform.openai.com/api-keys

### 3. Configure Settings

Edit `config.json` to set up your folders and preferences:

- **inputFolder** - Source text folder (English)
- **translitFolder** - Folder with Ukrainian transliteration files
- **outputFolder** - Where translated files will be saved
- **role** - Path to role/system prompt file
- **rulesStyle** - Path to style rules file
- **rulesTranslit** - Path to transliteration rules file
- **promptTemplate** - Path to prompt template file (for full mode)
- **promptTemplateV2** - Path to prompt template for verses-only mode (optional)
- **model** - OpenAI model to use (e.g., "gpt-4o", "gpt-4.1", "gpt-5.1")
- **cacheFolder** - Where to store translation cache
- **debug** - Enable/disable cost and token tracking

## Usage

### Translation Modes

The tool supports two translation modes:

**Verses-Only Mode (default)** - Extracts verses, translates them with multiple variants, then merges back with transliteration
```bash
node translate.js filename.md
node translate.js filename.md --mode=verses-only
```

This mode generates multiple translation variants using different temperatures (configured in `TEMPERATURES` array) and is useful when you want to preserve the exact transliteration structure and only add translations to verses.

**Full Mode** - Translates complete text with transliteration structure (single variant)
```bash
node translate.js filename.md --mode=full
```

### Translate a Single File

Translates a single file, always bypassing cache (forces fresh translation):

```bash
node translate.js filename.md
node translate.js filename.md --mode=verses-only
```

Example:
```bash
node translate.js bhajan-001.md
node translate.js bhajan-001.md --mode=verses-only
```

### Translate All Files

Processes all `.md` files in the transliteration folder, using cache when available:

```bash
node translate.js all
node translate.js all --mode=verses-only
```

By default, only 10 files are processed per run. To change the limit:

```bash
node translate.js all --limit=20
node translate.js all --limit=100
node translate.js all --mode=verses-only --limit=5
```

### Debug Mode

View the full prompt without making an API request:

```bash
node translate.js filename.md --debug
node translate.js all --debug
node translate.js all --limit=5 --debug --mode=full
```

### Debug JSON Output

Write detailed debug information to JSON files for verse extraction and merging analysis:

```bash
node translate.js filename.md --debug-json
node translate.js all --limit=5 --debug-json
```

JSON files are written to `cache/json/<song-id>/` folder.

### Cache Restoration

You can restore and reprocess cached translations by specifying the cache file directly:

```bash
node translate.js filename.md.txt
node translate.js filename.md.txt --mode=full
```

This loads the cached translation data and reprocesses it with the current mode, useful for testing different output modes without re-translating.

## How It Works

### Full Mode (default)

1. **Input Collection**
   - Reads source text from the input folder
   - Reads transliteration from the translit folder
   - Validates that source file exists

2. **Prompt Construction**
   - Loads role/system prompt (translator's role and general guidelines)
   - Loads style rules (style preferences and terminology)
   - Loads transliteration rules (Sanskrit/Bengali name handling)
   - Fills prompt template with input text and transliteration

3. **Translation**
   - Sends request to OpenAI API with layered prompts
   - Receives Ukrainian prose translation

4. **Output**
   - Cleans output (removes markers if present)
   - Saves translation to output folder
   - Caches result to avoid re-processing (except for single file mode)
   - Displays cost information (if debug enabled)

### Verses-Only Mode (`--mode=verses-only`, default)

1. **Input Collection** - Same as full mode

2. **Verse Extraction**
   - Extracts only verse structure from transliteration using `extractVersesTranslation()`
   - Preserves metadata and verse boundaries

3. **Prompt Construction**
   - Uses `promptTemplateV2` (if configured) or falls back to `promptTemplate`
   - Generates multiple translation requests with different temperatures

4. **Multiple Translations**
   - Sends multiple requests to API with different temperature values (configured in `TEMPERATURES` array)
   - Each temperature produces a different translation variant
   - Default: generates 3 variants with temperatures [0.6, 1, 1.4]

5. **Translation & Merging**
   - Receives multiple translated verse variants from API
   - Merges all translations back into original transliteration using `mergeVersesAndTranslation()`
   - Preserves original structure, adds all translation variants
   - Outputs separated by `---VARIANT-SEPARATOR---` in cache

6. **Output** - Saves merged result with all variants

## Project Structure

```
ai-translate/
├── config.json              # Configuration settings
├── translate.js             # Main translation script
├── debug.js                 # Token usage and cost tracking
├── song-verses-utils.js     # Verse extraction and merging utilities
├── utils/
│   └── Song.js              # Song parsing and rendering
├── rules/
│   ├── role.md              # System role and general translation rules
│   ├── style_rules.md       # Style preferences and terminology
│   └── transliteration_rules.md  # Sanskrit/Bengali transliteration guidelines
├── prompts/
│   ├── prompt.txt           # Prompt template (full mode)
│   └── prompt-v2.txt        # Prompt template (verses-only mode, optional)
├── cache/                   # Cached translations (auto-created, .txt format)
├── texts/
│   ├── en/songs/            # English source texts
│   ├── ua-in/songs/         # Ukrainian transliteration
│   └── ua-out/songs/        # Ukrainian translations (output)
└── .env                     # API key configuration
```

## Caching

Translated files are cached as human-readable `.txt` files in the `cache/` folder when using `node translate.js all`. Cache files include:
- Metadata (model, timestamp, request time, temperatures used, cost)
- All prompt components (role, style rules, transliteration rules, filled prompt)
- Final output (multiple variants separated by `---VARIANT-SEPARATOR---` in verses-only mode)

Single file translations always bypass cache for fresh results.

To re-translate a cached file:
1. Use single file mode: `node translate.js filename.md`
2. Or delete the cache file and run `all` mode again
3. Or restore and reprocess: `node translate.js filename.md.txt --mode=full`

Cache files use the same filename as the source with `.txt` extension (e.g., `bhajan-001.md.txt`).

### JSON Debug Cache

When `--debug-json` flag is used, additional JSON files are written to `cache/json/<song-id>/` containing:
- Verse extraction results
- Translation merging steps
- Intermediate processing data

This is useful for debugging the verse extraction and merging logic.

## Cost Estimation

When `debug: true` in config, the tool displays:
- Prompt tokens used
- Completion tokens used
- Total tokens
- Estimated cost per request
- Total cost for the run

Pricing is configured in `config.json` under the `pricing` section.

## License

ISC
