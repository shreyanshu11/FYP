from flask import Flask, request, jsonify
import whisper
import os

# 🔥 Add this line (VERY IMPORTANT)
os.environ["PATH"] += os.pathsep + r"C:\Users\dwive\OneDrive\Desktop\FYP\voice\ffmpeg-8.1-essentials_build\bin"

app = Flask(__name__)

model = whisper.load_model("small")

@app.route("/voice", methods=["POST"])
def speech_to_text():
    print("🔥 Request received")

    file = request.files["audio"]
    filepath = "temp_audio.webm"   # ✅ keep extension

    file.save(filepath)

    try:
        print("📁 File received:", file.filename)
        print("📦 File size:", os.path.getsize(filepath))

        result = model.transcribe(filepath,language="en",fp16=False)

        text = result["text"].strip()

        print("🎤 Recognized Text:", text)

        os.remove(filepath)

        return jsonify({"text": text})

    except Exception as e:
        print("❌ Error:", str(e))
        return jsonify({"text": "", "error": str(e)})

if __name__ == "__main__":
    app.run(port=5001, debug=True)