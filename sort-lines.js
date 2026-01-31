import fs from "fs/promises";

async function sortLines(filePath, { removeDuplicates = false, caseSensitive = false } = {}) {
	try {
		const content = await fs.readFile(filePath, "utf8");
		let lines = content.split('\n');
		
		const originalCount = lines.length;
		
		// Remove duplicates if requested
		if (removeDuplicates) {
			lines = Array.from(new Set(lines));
			const duplicatesRemoved = originalCount - lines.length;
			if (duplicatesRemoved > 0) {
				console.log(`✓ Removed ${duplicatesRemoved} duplicate line(s)`);
			}
		}
		
		// Sort lines alphabetically
		const sorted = caseSensitive
		? lines.sort((a, b) => {
			// Simple case-sensitive sort: uppercase first, then by string value
			if (a < b) return -1;
			if (a > b) return 1;
			return 0;
		})
		: lines.sort((a, b) => a.localeCompare(b, 'uk'));
	
		await fs.writeFile(filePath, sorted.join('\n'), "utf8");
	
		console.log(`✓ Sorted ${lines.length} lines in: ${filePath}`);
	} catch (error) {
		console.error(`Error: ${error.message}`);
		process.exit(1);
	}
}

async function run() {
	const args = process.argv.slice(2);
	const removeDuplicates = args.includes("--unique");
	const caseSensitive = args.includes("--case-sensitive");
	const filePath = args.find(a => !a.startsWith("--"));

	if (!filePath) {
		console.log("Usage: node sort-lines.js <file.txt> [--unique] [--case-sensitive]");
		console.log("\nOptions:");
		console.log("  --unique: Remove duplicate lines before sorting");
		console.log("  --case-sensitive: Sort with case sensitivity (uppercase/lowercase separated)");
		console.log("\nExamples:");
		console.log("  node sort-lines.js texts/ua-all-words/all_words_edited.txt");
		console.log("  node sort-lines.js texts/ua-all-words/all_words_edited.txt --unique");
		console.log("  node sort-lines.js texts/ua-all-words/all_words_edited.txt --case-sensitive");
		return;
	}

	await sortLines(filePath, { removeDuplicates, caseSensitive });
}

run();
