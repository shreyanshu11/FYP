const mongoose = require("mongoose");
const axios = require("axios");
const Document = require("./models/document");

mongoose.connect("mongodb://127.0.0.1:27017/docDB")
  .then(() => console.log("MongoDB Connected"))
  .catch(err => console.log(err));

// ✅ FUNCTION: SPLIT TEXT INTO CHUNKS
const DEFAULT_CHUNK_SIZE = parseInt(process.env.CHUNK_SIZE || "500", 10);
const DEFAULT_CHUNK_OVERLAP = parseInt(process.env.CHUNK_OVERLAP || "100", 10);

function splitText(text, chunkSize = DEFAULT_CHUNK_SIZE, overlap = DEFAULT_CHUNK_OVERLAP) {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks = [];
  const step = Math.max(1, chunkSize - overlap);

  let index = 0;
  for (let start = 0; start < words.length; start += step) {
    const end = Math.min(words.length, start + chunkSize);
    const chunkWords = words.slice(start, end);
    chunks.push({
      text: chunkWords.join(" "),
      chunkIndex: index++,
      startWord: start,
      endWord: end - 1
    });
    if (end === words.length) break;
  }

  return chunks;
}

async function generateEmbeddings() {
  const docs = await Document.find({
    ocr_text: { $exists: true, $ne: "" }
  });

  console.log("Total docs found:", docs.length);

  for (let doc of docs) {

    console.log("Processing:", doc.title);

    const fullText =
      (doc.title || "") + " " +
      (doc.ocr_text || "") + " " +
      (doc.tags || []).join(" ");

    // ✅ SPLIT TEXT (chunk size and overlap controlled by env `CHUNK_SIZE` / `CHUNK_OVERLAP`)
    const chunks = splitText(fullText);

    // ✅ CHANGE STARTS HERE
    let chunkData = [];

    for (let chunkObj of chunks) {
      const chunk = chunkObj.text;
      try {
        const res = await axios.post(
          "http://localhost:11434/api/embeddings",
          {
            model: "nomic-embed-text",
            prompt: chunk
          }
        );

        // ✅ STORE TEXT + EMBEDDING + METADATA
        chunkData.push({
          text: chunk,
          embedding: res.data.embedding,
          chunkIndex: chunkObj.chunkIndex,
          startWord: chunkObj.startWord,
          endWord: chunkObj.endWord
        });

      } catch (err) {
        console.log("Chunk failed, skipping...");
      }
    }

    if (chunkData.length === 0) {
      console.log("❌ No embeddings for:", doc.title);
      continue;
    }

    // ✅ SAVE CHUNKS INSTEAD OF AVG EMBEDDING
    doc.chunks = chunkData;
    await doc.save();

    console.log("✅ Stored chunks for:", doc.title);
  }

  console.log("🎉 DONE");
  process.exit();
}

generateEmbeddings();