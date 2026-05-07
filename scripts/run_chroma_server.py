import uvicorn
import importlib

# Import the server module directly so this script works when executed from the repo root
try:
	chroma_server = importlib.import_module("scripts.chroma_server")
except ModuleNotFoundError:
	# Fallback: try loading from file path
	import sys
	from pathlib import Path
	repo_root = Path(__file__).resolve().parents[1]
	sys.path.insert(0, str(repo_root))
	chroma_server = importlib.import_module("scripts.chroma_server")

uvicorn.run(chroma_server.app, host="127.0.0.1", port=8000)