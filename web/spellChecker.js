const natural = require("natural");

let spellChecker = null;

// Build dictionary from database
async function buildDictionary(Document) {
  const docs = await Document.find({});
  let words = [];

  docs.forEach(doc => {

    if (doc.title) {
      words.push(...doc.title.toLowerCase().split(/\s+/));
    }

    if (doc.tags) {
      words.push(...doc.tags.map(t => t.toLowerCase()));
    }

    if (doc.ocr_text) {
      words.push(...doc.ocr_text.toLowerCase().split(/\s+/));
    }

  });

  // Remove duplicates
  const uniqueWords = [...new Set(words)];

  spellChecker = new natural.Spellcheck(uniqueWords);

  console.log("✅ Dictionary built with", uniqueWords.length, "words");
}


// Get corrected word
function getCorrectedWord(word) {

  if (!spellChecker) return word;

  const suggestions = spellChecker.getCorrections(word, 1);

  if (suggestions.length > 0) {
    return suggestions[0];
  }

  return word;
}


module.exports = {
  buildDictionary,
  getCorrectedWord
};