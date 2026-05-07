const mongoose = require('mongoose');

// Schema for a document
const documentSchema = new mongoose.Schema({
    title: { type: String, required: true },
    file_path: { type: String, required: true },
    ocr_text: { type: String, default: "" },
    file_type: { type: String, default: "pdf" },
    tags: { type: [String], default: [] },

    // ✅ ✅ NEW: EMBEDDING FIELD (IMPORTANT)
    chunks: [
        {
            text: String,
            embedding: [Number],
            chunkIndex: Number,
            startWord: Number,
            endWord: Number,
            // optional: pageRange can be filled if OCR provides page-level text
            pageRange: String
        }
    ]
    
});

// ✅ Text Index (you can keep it — optional for fallback search)
documentSchema.index(
    { title: "text", ocr_text: "text", tags: "text" },
    {
        weights: {
            title: 3,
            tags: 2,
            ocr_text: 5
        },
        name: "DocumentTextIndex"
    }
);

const Document = mongoose.model("Document", documentSchema);

module.exports = Document;