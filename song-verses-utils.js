import { Song } from "./utils/Song.js";

export function extractVersesTranslation(song_text) {
    const song = new Song({text: song_text, debug_verses_numbers: true});
    const json = song.json;
    json.meta = {};
    json.attributes = {};
    delete json.title;
    delete json.author;
    delete json.subtitle;

    json.verses.forEach(v => {
        delete v.subtitle;
        delete v.text;
        delete v.word_by_word;
    });

    return song.render();
};

function fixFirstEmptyVerse(transliterationSong, translatedSong, diff) {
    if (transliterationSong.json.verses.length === translatedSong.json.verses.length + diff) {
        if (transliterationSong.json.verses[diff].number === translatedSong.json.verses[0].number) {
            for(var i = 0; i < diff; i++) {
                translatedSong.json.verses.unshift({});
            }
        }
    }
}

export function mergeVersesAndTranslation(verses_transliteration, source_translation, translations, additional_meta = {}, logJson) {

    const transliterationSong = new Song({text: verses_transliteration, debug_verses_numbers: true});
    logJson('transliteration', transliterationSong.json);

    let all_translations;

    // Add meta.
    if (transliterationSong.json.meta.translation) {
        Object.assign(transliterationSong.json.meta, additional_meta);

        const prepared_source = extractVersesTranslation(source_translation);
        all_translations = [prepared_source, ...translations];

    } else {
        // Fix existing translation.
        all_translations = translations;

        transliterationSong.json.verses.forEach((v, idx) => {
            if (transliterationSong.json.verses[idx]?.translation?.length) {
                transliterationSong.json.verses[idx].translation = [];
            }
        });
    }

    all_translations.forEach((translated, idx) => {
        const translatedSong = new Song({text: translated, debug_verses_numbers: true});
        logJson(idx ? 'text' + idx : 'source', translatedSong.json);

        // Add first empty verse. Maybe two.
        fixFirstEmptyVerse(transliterationSong, translatedSong, 2);
        fixFirstEmptyVerse(transliterationSong, translatedSong, 1);

        if (transliterationSong.json.verses.length !== translatedSong.json.verses.length) {
            console.error('Wrong song verses count:', transliterationSong.json.verses.length, translatedSong.json.verses.length);

            transliterationSong.json.meta.errors = 'wrong verses count, check original'
        }

        transliterationSong.json.verses.forEach((v, idx) => {
            if (translatedSong.json.verses[idx]?.translation) {
                transliterationSong.json.verses[idx].translation.push(...translatedSong.json.verses[idx].translation);
            }
        });

        // Append exceeded translations to last verse.
        if (translatedSong.json.verses.length > transliterationSong.json.verses.length) {

            let verses = transliterationSong.json.verses;

            let last_verse = verses[verses.length - 1];

            for(var idx = transliterationSong.json.verses.length; idx < translatedSong.json.verses.length; idx++) {
                last_verse.translation.push(...translatedSong.json.verses[idx].translation);
            }
        }
    });

    // Hide 0 verses numbers.
    transliterationSong.debug_verses_numbers = false;
    return transliterationSong.render();
};
