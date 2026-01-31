# 03-cache-to-parts-files.js

## Description

This script extracts translation variants from cached files in the `./cache` folder and saves them as separate markdown files in the output parts directory.

## Purpose

After translations are generated and cached (by `01-translate.js`), this script splits multi-variant translations into individual files for easier management and further processing. Each cache file may contain multiple translation variants separated by `---VARIANT-SEPARATOR---`, and this script extracts each variant into its own file.

## How It Works

1. Reads cache files from `config.cacheFolder` (default: `./cache`)
2. Parses the cache structure using section headers (`--- SECTION ---`)
3. Extracts the OUTPUT section which contains translation variants
4. Splits by `VARIANT_SEPARATOR` if multiple variants exist
5. Saves each variant to `config.outputPartsFolder/<song-id>/<variant-number>.md`

## Output Structure

```
texts/ua-out/parts/
├── aruna-basane-sonara-suraja/
│   ├── 1.md
│   ├── 2.md
│   └── 3.md
├── bhaja-re-bhaja-re-amar-mana-ati-manda/
│   ├── 1.md
│   └── 2.md
└── ...
```

## Usage

Process a specific file:
```bash
node 03-cache-to-parts-files.js <filename>
```

Process all cache files:
```bash
node 03-cache-to-parts-files.js all
```

### Options

- `--limit=N` - Maximum number of files to process when using 'all' (default: 10)
- `--debug` - Print content without saving files

### Examples

```bash
# Process all cache files with default limit (10)
node 03-cache-to-parts-files.js all

# Process up to 200 cache files
node 03-cache-to-parts-files.js all --limit=200

# Process a specific song
node 03-cache-to-parts-files.js aruna-basane-sonara-suraja.md.txt

# Debug mode - see what would be extracted without saving
node 03-cache-to-parts-files.js all --limit=5 --debug
```

## Configuration

The script uses `config.json` settings:
- `cacheFolder` - Input directory containing cached translations
- `outputPartsFolder` - Output directory for extracted parts

## Related Scripts

- `01-translate.js` - Generates translations and caches them
- `02-extract-names.js` - Extracts proper names from translations
