import os
import traceback
try:
    import chromadb
    from chromadb.config import Settings
    print('chromadb imported, version:', getattr(chromadb, '__version__', 'unknown'))
    try:
        c = chromadb.Client(Settings(chroma_db_impl='duckdb+parquet', persist_directory='chroma_db_test'))
        print('Created client with Settings:', type(c))
    except Exception as e:
        print('Settings client failed:', repr(e))
        c = chromadb.Client()
        print('Created fallback client:', type(c))
    try:
        c.persist()
        print('persist() succeeded')
    except Exception as e:
        print('persist() failed:', repr(e))
    print('chroma_db_test exists:', os.path.exists('chroma_db_test'))
except Exception as e:
    print('Import failed:', repr(e))
    traceback.print_exc()
