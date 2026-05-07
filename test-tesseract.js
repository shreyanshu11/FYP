
pdf_path = r"C:\Users\dwive\Downloads\WhatsApp Image 2025-08-28 at 15.06.27_e902c33c.pdf";
poppler_path = r"C:\Users\dwive\Downloads\Release-25.07.0-0\poppler-25.07.0\Library\bin"

pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"


async function extractScannedPdfText(filePath) {
  try {
    // Load the PDF
    const fileData = fs.readFileSync(filePath);
    const pdfDoc = await PDFDocument.load(fileData);

    let fullText = "";

    // Loop through pages
    for (let i = 0; i < pdfDoc.getPageCount(); i++) {
      const page = pdfDoc.getPage(i);
      const images = page.node.Resources()?.XObject();

      if (images) {
        for (const [name, object] of images.entries()) {
          // Extract image bytes from the page
          const imageBytes = object.get("DecodedBytes");
          if (imageBytes) {
            // Run OCR on the extracted image bytes directly in memory
            const { data } = await Tesseract.recognize(imageBytes, "eng", {
              logger: (m) => console.log(`Page ${i + 1}: ${m.status} ${Math.round(m.progress * 100)}%`),
            });
            fullText += data.text + "\n";
          }
        }
      }
    }
    return fullText.trim();
  } catch (err) {
    console.error("Scanned PDF OCR Error:", err);
    return "";
  }
}