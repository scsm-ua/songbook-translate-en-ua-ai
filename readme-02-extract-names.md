# 02-extract-names.js

## Description

This script extracts proper names (deities, places, people, Sanskrit terms) from translation cache files using AI and saves them as formatted lists for further processing.

## Purpose

After translations are generated and cached (by `01-translate.js`), this script identifies and extracts proper nouns, names, and significant terms that should be preserved or handled specially in the translation process. The extracted names can be used to create glossaries, ensure consistent terminology, or flag terms that need special attention.

## How It Works

1. Reads cache files from `config.cacheFolder` (default: `./cache`)
2. Parses the cache structure using section headers (`--- SECTION ---`)
3. Extracts the OUTPUT section which contains translation variants
4. Splits by `VARIANT_SEPARATOR` if multiple variants exist
5. For each variant:
   - Checks the extraction cache to avoid reprocessing
   - Builds a prompt using the template from `config.promptExtractNames`
   - Calls OpenAI API to extract names using `config.roleExtractNames`
   - Saves extracted names to `config.extractNamesOutputFolder/songs/<song-id>-<variant>.txt`
   - Caches the results in `config.extractNamesCacheFolder`
6. Aggregates all unique extracted names into `all.txt`

## Output Structure

```
cache-extract-names/
├── songs/
│   ├── aruna-basane-sonara-suraja-1.txt
│   ├── aruna-basane-sonara-suraja-2.txt
│   ├── bhaja-re-bhaja-re-amar-mana-ati-manda-1.txt
│   └── ...
└── all.txt  (aggregated unique names from all songs)
```

## Usage

Process a specific file:
```bash
node 02-extract-names.js <filename>
```

Process all cache files:
```bash
node 02-extract-names.js all
```

### Options

- `--limit=N` - Maximum number of files to process when using 'all' (default: 10)
- `--debug` - Print the filled prompt without calling the API

### Examples

```bash
# Process all cache files with default limit (10)
node 02-extract-names.js all

# Process up to 50 cache files
node 02-extract-names.js all --limit=50

# Process a specific song (ignores cache, always reprocesses)
node 02-extract-names.js aruna-basane-sonara-suraja.md.txt

# Debug mode - see the prompt without making API calls
node 02-extract-names.js aruna-basane-sonara-suraja.md.txt --debug
```

## Configuration

The script uses `config.json` settings:
- `model` - OpenAI model to use
- `pricing` - Model pricing configuration for cost estimation
- `cacheFolder` - Input directory containing cached translations
- `extractNamesOutputFolder` - Output directory for extracted names
- `extractNamesCacheFolder` - Cache directory to store extraction results
- `promptExtractNames` - Path to prompt template file
- `roleExtractNames` - Path to system role prompt file

## Features

- **Caching**: Automatically caches extraction results to avoid redundant API calls
- **Cost Tracking**: Displays estimated API costs for each request and total cost
- **Multi-variant Support**: Handles multiple translation variants from a single cache file
- **Aggregation**: Creates a master list of all unique extracted names
- **Debug Mode**: Preview prompts without making API calls

## Environment Variables

Requires `OPENAI_API_KEY` in `.env` file.

## Related Scripts

- `01-translate.js` - Generates translations that are analyzed by this script
- `03-cache-to-parts-files.js` - Extracts translation parts to separate files
