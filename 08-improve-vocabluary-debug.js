import fs from 'fs';
import path from 'path';

// Directories
const songsDir = 'texts/ua-vocabluary/songs';
const outputDir = 'texts/ua-vocabluary/songs-with-links';
const songsLinkDir = 'texts/ua-out/songs';

// Create output directory if it doesn't exist
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

// Get all files in the songs directory
const files = fs.readdirSync(songsDir);

// Group files by base name
const songGroups = {};
files.forEach(file => {
  // Match pattern: {songname}.md-{number}.txt
  const match = file.match(/^(.+\.md)-(\d+)\.txt$/);
  if (match) {
    const baseName = match[1];
    const partNumber = parseInt(match[2]);
    
    if (!songGroups[baseName]) {
      songGroups[baseName] = [];
    }
    songGroups[baseName].push({ file, partNumber });
  }
});

// Process each song group
Object.keys(songGroups).forEach(baseName => {
  console.log(`Processing: ${baseName}`);
  
  // Sort parts by number
  const parts = songGroups[baseName].sort((a, b) => a.partNumber - b.partNumber);
  
  // Read and merge all parts
  const contents = parts.map(part => {
    const filePath = path.join(songsDir, part.file);
    return fs.readFileSync(filePath, 'utf8');
  });
  
  // Create the output content with song link
  // Relative path from texts/ua-vocabluary/songs-with-links/ to texts/ua-out/songs/
  const relativeLink = `../../ua-out/songs/${baseName}`;
  const outputContent = `[song](${relativeLink})\n\n${contents.join('\n\n')}`;
  
  // Write merged file
  const outputPath = path.join(outputDir, baseName);
  fs.writeFileSync(outputPath, outputContent, 'utf8');
  
  console.log(`  ✓ Merged ${parts.length} parts into ${outputPath}`);
});

console.log(`\nDone! Processed ${Object.keys(songGroups).length} songs.`);
