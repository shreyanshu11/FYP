const axios = require("axios");
const fs = require("fs");

async function extractTextWithOCRSpace(filePath) {
  const apiKey = "helloworld"; // Free test key

  try {
    const formData = {
      apikey: apiKey,
      language: "eng",
      isOverlayRequired: false
    };

    const response = await axios.post(
      "https://api.ocr.space/parse/image",
      fs.createReadStream(filePath),
      {
        headers: {
          apikey: apiKey,
        },
        params: formData,
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
      }
    );

    if (response.data && response.data.ParsedResults) {
      return response.data.ParsedResults[0].ParsedText;
    } else {
      console.error("OCR.Space Error:", response.data);
      return "";
    }
  } catch (err) {
    console.error("OCR.Space API Error:", err.message);
    return "";
  }
}

module.exports = extractTextWithOCRSpace;
