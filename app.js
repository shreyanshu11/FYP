const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const bodyParser = require("body-parser");
const path = require("path");
const fs = require("fs");
const pdfParse = require("pdf-parse");
const { exec } = require("child_process");
const Document = require("./models/document");
const axios = require("axios");
const FormData = require("form-data");
const { PDFDocument } = require("pdf-lib");
const natural = require("natural");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cosineSimilarity = require("cosine-similarity");




let spellChecker = null;

async function buildSpellDictionary() {
  try {

    console.log("📚 Building spell dictionary...");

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

    const uniqueWords = [...new Set(words)];

    spellChecker = new natural.Spellcheck(uniqueWords);

    console.log("✅ Dictionary ready with", uniqueWords.length, "words");

  } catch (err) {
    console.error("❌ Dictionary build failed:", err);
  }
}



const STOP_WORDS = ["dr", "mr", "mrs", "ms", "prof"];

function isInitial(word) {
  return /^[a-zA-Z]\.?$/.test(word); // s, s., b, b.
}

function correctSpelling(word) {

  if (!spellChecker) return word;

  const cleanWord = word.toLowerCase();

  // 🚫 DO NOT TOUCH SHORT WORDS OR INITIALS
  if (cleanWord.length <= 2) return word;

  // 🚫 DO NOT TOUCH TITLES
  if (STOP_WORDS.includes(cleanWord)) return word;

  // 🚫 DO NOT TOUCH INITIALS (S., B.)
  if (isInitial(word)) return word;

  const suggestions = spellChecker.getCorrections(cleanWord, 2);

  if (suggestions.length > 0) {
    return suggestions[0];
  }

  return word;
}



async function startOllama() {
  try {
    await axios.get("http://localhost:11434/api/version");
    console.log("✅ Ollama is already running!");
  } catch (err) {
    console.log("⚙️ Starting Ollama...");
    exec("ollama serve", (error) => {
      if (error) console.error("❌ Failed to start Ollama:", error.message);
      else console.log("✅ Ollama started successfully!");
    });
  }
}



// Base url for local Ollama
const OLLAMA_BASE = "http://localhost:11434";

// Try to discover models and endpoints
async function queryOllama(userQuery) {
  const axios = require("axios");

  try {
    console.log("🔍 User query:", userQuery);

    const response = await axios.post(
      "http://localhost:11434/api/generate",
      {
        model: "llama3:latest",
        prompt: `Extract only important keywords for searching documents. Do NOT explain anything.   Return only the keywords separated by commas.
        RULES:
        - DO NOT change words
        - DO NOT remove titles like Dr., Mr., Prof.
        - DO NOT modify initials like S. B.
        - KEEP names exactly as they are
        - Only remove unimportant filler words
        
        Example: 
        Input: "show me all documents where Ankit is present"
        Output: ankit
        Input: "find pdfs about machine learning report"
        Output: machine, learning, report
        Query: "${userQuery}"`,
        stream: false
      }
    );

    const rawText = response.data.response || "";
    console.log("🧠 Ollama raw output:", rawText);

    // Clean and split into keywords
    const keywords = rawText
      .replace(/[^a-zA-Z0-9., ]/g, "") // remove non-text chars
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean);

// ✅ CLEAN BAD TOKENS HERE
    const cleanedKeywords = keywords
     .filter(w => w.length > 1 || /^[a-zA-Z]\.$/.test(w)) // keep initials like S.
    .filter(w => !["as", "ab"].includes(w)); // remove junk

    // If Ollama returns nothing, use the original user query
    const finalKeywords = keywords.length ? keywords : userQuery.toLowerCase().split(/\s+/);

    console.log("🧩 Final cleaned keywords:", finalKeywords);
    return finalKeywords;
  } catch (err) {
    console.error("❌ Ollama query failed:", err.message);
    return userQuery.toLowerCase().split(/\s+/);
  }
}


function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); // Escapes all regex special chars
}








// Directly paste your Azure credentials here (for testing)
const AZ_ENDPOINT = "https://shvisionocr.cognitiveservices.azure.com/"; // example endpoint
const AZ_KEY = "48Z3Y6VJLqEqahpHRVE3zXHriujcNKSxwxFul32IHys9HAgJ7H1rJQQJ99BJACGhslBXJ3w3AAAFACOG8ZFF"; // paste your key here





const app = express();
app.set("view engine", "ejs");
app.use(express.static("uploads"));
app.use(bodyParser.urlencoded({ extended: true }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use('/web', express.static(path.join(__dirname, 'build', 'web')));
app.use("/pdfjs", express.static(__dirname + "/pdfjs"));




// ---------------- MONGO CONNECTION ----------------
mongoose.connect("mongodb://127.0.0.1:27017/docDB", {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
.then(() => console.log("✅ MongoDB Connected"))
.catch((err) => console.error("❌ MongoDB Connection Error:", err));

mongoose.connection.once("open", async () => {

  await buildSpellDictionary();

});

// ---------------- MULTER SETUP ----------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "uploads/"),
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname)),
});
const upload = multer({ storage });

// ---------------- microsoft azure API ----------------
async function extractWithAzureOCR(filePath) {
  try {
    console.log("⚡ Using Azure Computer Vision OCR...");

    const url = `${AZ_ENDPOINT}/vision/v3.2/read/analyze`;
    const fileStream = fs.createReadStream(filePath);

    // STEP 1: Upload file to Azure
    const uploadResp = await axios.post(url, fileStream, {
      headers: {
        "Ocp-Apim-Subscription-Key": AZ_KEY,
        "Content-Type": "application/octet-stream",
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      validateStatus: s => s === 202 || s === 429, // ✅ allow 429
    });

    // ⏳ HANDLE RATE LIMIT AT UPLOAD
    if (uploadResp.status === 429) {
      const waitTime = parseInt(uploadResp.headers["retry-after"] || "35", 10);
      console.warn(`⏳ Azure upload rate-limited. Waiting ${waitTime}s...`);
      await new Promise(r => setTimeout(r, waitTime * 1000));
      return extractWithAzureOCR(filePath); // retry
    }

    const operationLocation =
      uploadResp.headers["operation-location"] ||
      uploadResp.headers["Operation-Location"];

    if (!operationLocation) {
      console.error("❌ No operation-location header found.");
      return "";
    }

    // STEP 2: Poll for results (slower & safer)
    let result = null;
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 2000)); // ⬅️ slower polling

      const check = await axios.get(operationLocation, {
        headers: { "Ocp-Apim-Subscription-Key": AZ_KEY },
        validateStatus: s => s === 200 || s === 429,
      });

      // ⏳ HANDLE RATE LIMIT DURING POLLING
      if (check.status === 429) {
        const waitTime = parseInt(check.headers["retry-after"] || "35", 10);
        console.warn(`⏳ Azure polling rate-limited. Waiting ${waitTime}s...`);
        await new Promise(r => setTimeout(r, waitTime * 1000));
        continue;
      }

      if (check.data.status === "succeeded") {
        result = check.data;
        break;
      } else if (check.data.status === "failed") {
        console.error("❌ Azure OCR failed:", check.data);
        return "";
      }
    }

    // STEP 3: Extract text
    const pages = result?.analyzeResult?.readResults || [];
    let fullText = "";

    for (const page of pages) {
      for (const line of page.lines || []) {
        fullText += line.text + "\n";
      }
    }

    console.log("✅ OCR extraction complete.");
    return fullText.trim();

  } catch (err) {
    console.error("❌ Azure OCR Error:", err.message);
    return "";
  }
}


// ---------------- PDF SPLIT ----------------
async function splitPDF(inputPath, pagesPerChunk = 5) {
  const pdfBytes = fs.readFileSync(inputPath);
  const pdfDoc = await PDFDocument.load(pdfBytes);
  const totalPages = pdfDoc.getPageCount();
  const chunks = [];

  for (let i = 0; i < totalPages; i += pagesPerChunk) {
    const newPdf = await PDFDocument.create();
    const pages = await newPdf.copyPages(
      pdfDoc,
      Array.from(
        { length: Math.min(pagesPerChunk, totalPages - i) },
        (_, idx) => i + idx
      )
    );
    pages.forEach(p => newPdf.addPage(p));

    const chunkPath = inputPath.replace(".pdf", `_chunk_${i}.pdf`);
    fs.writeFileSync(chunkPath, await newPdf.save());
    chunks.push(chunkPath);
  }

  return chunks;
}

async function extractText(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const fileSizeMB = fs.statSync(filePath).size / (1024 * 1024);

  if (ext === ".pdf") {
    // 1️⃣ Try native text extraction (digital PDF)
    try {
      const data = await pdfParse(fs.readFileSync(filePath));
      if (data.text && data.text.trim().length > 50) {
        console.log("✅ Extracted using pdf-parse");
        return data.text;
      }
    } catch {
      console.warn("⚠️ pdf-parse failed");
    }

    // 2️⃣ Small scanned PDF
    if (fileSizeMB <= 4) {
      console.log("⚡ Small scanned PDF → Azure OCR");
      return await extractWithAzureOCR(filePath);
    }

    // 3️⃣ Large scanned PDF → SPLIT
    console.log("⚠️ Large PDF → Splitting into chunks");
    const chunks = await splitPDF(filePath, 5);
    let finalText = "";

    for (const chunk of chunks) {
      finalText += (await extractWithAzureOCR(chunk)) + "\n";
      fs.unlinkSync(chunk); // cleanup
      await sleep(5000);
    }

    return finalText.trim();
  }

  if ([".jpg", ".jpeg", ".png"].includes(ext)) {
    return await extractWithAzureOCR(filePath);
  }

  return "";
}

 /*  // ---------------- pdf compression function ----------------
async function compressPDF(inputPath) {
  const compressedPath = inputPath.replace(".pdf", "_compressed.pdf");

  const existingPdfBytes = fs.readFileSync(inputPath);
  const pdfDoc = await PDFDocument.load(existingPdfBytes);

  // Remove metadata (helps reduce size)
  pdfDoc.setTitle("");
  pdfDoc.setAuthor("");
  pdfDoc.setSubject("");
  pdfDoc.setKeywords([]);

  const pdfBytes = await pdfDoc.save({
    useObjectStreams: true,
    compress: true
  });

  fs.writeFileSync(compressedPath, pdfBytes);

  console.log("📉 PDF compressed:", compressedPath);
  return compressedPath;
}*/





// ---------------- ROUTES ----------------
app.get("/", async (req, res) => {
  const searchQuery = req.query.q;
  const suggestion = null;   // ✅ added so EJS will not throw error

  if (!searchQuery) return res.render("index", { results: [], searched: false, searchQuery: "", suggestion });

  const docs = await Document.find({
    $or: [
      { title: { $regex: searchQuery, $options: "i" } },
      { ocr_text: { $regex: searchQuery, $options: "i" } },
      { tags: { $regex: searchQuery, $options: "i" } },
    ],
  });

  res.render("index", { results: docs, searched: true, searchQuery, suggestion });
});

app.get("/upload", (req, res) => res.render("upload"));
app.post("/upload", upload.single("file"), async (req, res) => {
  try {
    let filePath = req.file.path;
    const fileSizeMB = req.file.size / (1024 * 1024);

    console.log(`📦 Uploaded file size: ${fileSizeMB.toFixed(2)} MB`);

    if (path.extname(filePath) === ".pdf" && fileSizeMB > 4) {
    console.log("⚠️ Large PDF detected → Will split during OCR");
    }


    // ✅ Extract text (Azure OCR will now succeed)
    const extractedText = await extractText(filePath);

    const newDoc = new Document({
      title: req.body.title,
      file_path: req.file.path, // 🔹 ORIGINAL PDF for viewing
      ocr_text: extractedText,
      tags: req.body.tags ? req.body.tags.split(",") : [],
    });

    await newDoc.save();
    await buildSpellDictionary();

    res.redirect("/");
  } catch (err) {
    console.error("❌ Upload Error:", err);
    res.status(500).send("Upload failed");
  }
});


app.get("/search", async (req, res) => {
    const searchQuery = req.query.word;
    if (!searchQuery) return res.redirect("/");

    try {
        // STEP 1: Extract keywords using Ollama
        const keywords = await queryOllama(searchQuery);

        // STEP 2: Correct spelling ONLY on keywords
        const correctedKeywords = keywords.map(k => correctSpelling(k));
        const suggestion = correctedKeywords.join(" ");

        // GOOGLE-STYLE LOGIC: 
        // Only provide a suggestion if it's actually different from the input
        const finalSuggestion = (suggestion.toLowerCase() !== searchQuery.toLowerCase()) 
                                ? suggestion 
                                : null;

        // Use the original query for the ACTUAL search results 
        // unless the user has already clicked the suggestion.
        const safeKeywords = keywords.map(escapeRegex);

        // STEP 3: Build MongoDB search query
        const orQueries = safeKeywords.map(word => ({
            $or: [
                { title: { $regex: word, $options: "i" } },
                { ocr_text: { $regex: word, $options: "i" } },
                { tags: { $regex: word, $options: "i" } }
            ]
        }));

        const docs = await Document.find({ $and: orQueries });

        res.render("index", {
            results: docs,
            searched: true,
            searchQuery: searchQuery,
            suggestion: finalSuggestion // Pass the null or the string
        });

    } catch (err) {
        console.error("❌ Search error:", err);
        res.status(500).send("Search error");
    }
});


/*// Delete all uploaded files and DB entries
app.get("/delete-all", async (req, res) => {
  const uploadDir = path.join(__dirname, "uploads");

  try {
    // 1) Delete all files from "uploads" folder
    const files = fs.readdirSync(uploadDir);
    for (const file of files) {
      fs.unlinkSync(path.join(uploadDir, file));
    }

    // 2) Delete all documents from MongoDB
    await Document.deleteMany({});

    res.send("✅ All uploaded files and database records deleted successfully!");
  } catch (err) {
    console.error("Delete-all error:", err);
    res.status(500).send("Error deleting files or database records");
  }
});
*/
app.post("/voice-search", upload.single("audio"), async (req, res) => {
  try {
    console.log("🔥 Voice request received");

    const audioPath = req.file.path;

    const formData = new FormData();
    formData.append("audio", fs.createReadStream(audioPath));

    // 🔗 Send to Flask (Vosk)
    const response = await axios.post(
      "http://127.0.0.1:5001/voice",
      formData,
      { headers: formData.getHeaders() }
    );

    const text = response.data.text;
    console.log("🎤 Recognized Text:", text);

    // 🧹 Delete temp file
    fs.unlinkSync(audioPath);

    // ❗ HANDLE EMPTY TEXT
    if (!text || text.trim() === "") {
      return res.send("/?error=NoSpeech");
    }

    // ✅ SEND URL (NOT redirect)
    const mode = req.query.mode; // get mode from frontend

    if (mode === "qa") {
    // 👉 For QA page → return only text
    res.send(text);
    } else {
    // 👉 For Search page → return redirect URL
    res.send(`/search?word=${encodeURIComponent(text)}`);
    }

  } catch (err) {
    console.error("❌ Voice search error:", err.message);
    res.status(500).send("/?error=VoiceFailed");
  }
});


app.get("/viewpdf", (req, res) => {
  const file = req.query.file;
  const keyword = req.query.keyword || "";
  res.render("pdfviewer", { file, keyword });
});


app.get("/view/:id", async (req, res) => {
  const doc = await Document.findById(req.params.id);
  if (!doc) return res.status(404).send("Document not found");
  res.render("view", { pdfPath: doc.pdfPath,
        searchWord: req.query.word });
});

app.get("/viewpdf/:id", async (req, res) => {
  const doc = await Document.findById(req.params.id);
  if (!doc) return res.status(404).send("Document not found");

  const pdfPath = "/" + doc.file_path; 
  const searchQuery = req.query.q || "";

  res.render("pdf_viewer", { pdfPath, searchQuery });
});

// Show PDF with highlighted text
// Render a page that will show the PDF (filename is just the file name, not path)
app.get('/view-pdf/uploads/:fileName', (req, res) => {
  const fileName = req.params.fileName;
  const searchWord = req.query.q || "";
  const pdfPath = `uploads/${fileName}`;
  res.render('viewPDF', { pdfPath, searchWord });
});




app.get('/web/viewer.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'web', 'viewer.html'));
});

app.get("/qa", (req, res) => {
    res.render("qa", {
        answer: null,
        doc: null
    });
});




app.get("/ask", async (req, res) => {
    try {
        const question = req.query.question;

        if (!question || question.trim() === "") {
            return res.render("qa", {
                answer: null,
                doc: null,
                question: ""
            });
        }

        console.log("Question:", question);

        // ================================
        // ✅ STEP 1: GET QUERY EMBEDDING
        // ================================
        const queryRes = await axios.post(
            "http://localhost:11434/api/embeddings",
            {
                model: "nomic-embed-text",
                prompt: question
            }
        );

        const queryEmbedding = queryRes.data.embedding;

        // ================================
        // ✅ STEP 2: FETCH DOCS WITH CHUNKS (with optional pre-filter by meeting identifiers)
        // ================================
       // ================================
// ✅ STEP 2: FETCH ALL RELEVANT DOCS
// ================================
        const TOP_K = parseInt(process.env.TOP_K || "8", 10); // Increased to find more needles
        const CONTEXT_TOP = parseInt(process.env.CONTEXT_TOP || "4", 10); // Increased for better AI context

// REMOVED the "meetingTokens" if/else block entirely.
// We want to search ALL chunks regardless of whether there is a number in the query.
      let docs = await Document.find({ chunks: { $exists: true, $ne: [] } });

      if (!docs.length) {
        return res.render("qa", {
        answer: "No documents with embeddings found. Please upload and process documents first.",
        doc: null,
        question
        });
     } 

        // ================================
        // ✅ STEP 3: COSINE SIMILARITY FUNCTION
        // ================================
        function cosineSimilarity(a, b) {
            const dot = a.reduce((sum, val, i) => sum + val * b[i], 0);
            const magA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
            const magB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
            return dot / (magA * magB);
        }

       // ================================
// ✅ UPDATED STEP 4: FIND BEST CHUNKS (With Recency Boost)
// ================================
  let scoredChunks = [];

  for (let doc of docs) {
     if (!doc.chunks) continue;

    // Extract meeting number from title (e.g., "73rd senate" -> 73)
    const titleMatch = doc.title.match(/(\d+)/);
    const meetingNum = titleMatch ? parseInt(titleMatch[1]) : 0;

    for (let chunkObj of doc.chunks) {
        let similarity = cosineSimilarity(queryEmbedding, chunkObj.embedding);

        // FRESHNESS BOOST: 
        // We add a small bonus based on how high the meeting number is.
        // This ensures a 73rd meeting chunk beats a 48th meeting chunk.
        const recencyBoost = meetingNum * 0.002; // Adjust 0.002 to change strength
        let finalScore = similarity + recencyBoost;

        scoredChunks.push({
            text: chunkObj.text,
            score: finalScore,
            meetingNum: meetingNum, // Store for the LLM to see
            docTitle: doc.title,
            // ... other fields
          });
      }
   }

        // ✅ SORT BEST FIRST
        scoredChunks.sort((a, b) => b.score - a.score);

        // ✅ TAKE TOP K CHUNKS, then select top CONTEXT_TOP to assemble context
        const topChunks = scoredChunks.slice(0, TOP_K);
        const contextChunks = topChunks.slice(0, CONTEXT_TOP);

        console.log("Top Scores:", topChunks.map(c => c.score));

        if (topChunks.length === 0) {
            return res.render("qa", {
                answer: "No relevant content found.",
                doc: null,
                question
            });
        }

        // ================================
        // ✅ STEP 5: MERGE CONTEXT (use `contextChunks` for the prompt)
        // ================================
        const context = contextChunks.map(c => `DOC:${c.docTitle} [chunk:${c.chunkIndex} words:${c.startWord}-${c.endWord}]\n${c.text}`).join("\n\n");

        console.log("SELECTED CHUNKS:\n", contextChunks.map(c => ({
          docTitle: c.docTitle,
          chunkIndex: c.chunkIndex,
          score: c.score,
          startWord: c.startWord,
          endWord: c.endWord
        })));

        console.log("FINAL CONTEXT:\n", context);

        // ================================
        // ✅ STEP 6: ASK OLLAMA (with timing)
        // Measure time from just after context generation until LLM response
        // Use high-resolution timer for accuracy
        const llmStart = process.hrtime.bigint();

        const response = await axios.post(
          "http://localhost:11434/api/generate",
          {
            model: "gemma3:4b ",
           prompt: `
    You are an Academic Assistant for VNIT Nagpur. 
    Below is the CONTEXT from various Senate Meeting minutes.

    RULES:
    1. Look for the "Resolution" line to find the final decision.
    2. If there are multiple meetings mentioned, the higher meeting number (e.g., 70th) is the most recent and correct rule.
    3. Be specific. If a number like 8.0 or 7.5 is mentioned in a Resolution, state it clearly.

    TEXT:
    ${context}

    QUESTION:
    ${question}

    ANSWER:
    `,
            stream: false
          }
        );

        const llmEnd = process.hrtime.bigint();
        const llmMs = Number(llmEnd - llmStart) / 1e6;

        let answer = response.data.response;

        console.log(`LLM response time: ${llmMs.toFixed(2)} ms`);

        if (!answer || answer.trim() === "") {
            answer = "Answer not found.";
        }

        console.log("Generated Answer:", answer);

        // ================================
        // ✅ STEP 7: SEND RESPONSE
        // ================================
        res.render("qa", {
            answer,
            doc: null,
            question
        });

    } catch (err) {
        console.log(err);

        res.render("qa", {
            answer: "Error occurred.",
            doc: null,
            question: req.query.question
        });
    }
});



startOllama();
app.listen(8080, () => console.log("🚀 Server started at http://localhost:8080"));
