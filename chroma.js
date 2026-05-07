import { ChromaClient } from "chromadb";

const client = new ChromaClient({
    path: "http://localhost:8000"
});

let collection;

export async function initChroma() {
    collection = await client.getOrCreateCollection({
        name: "documents"
    });
}

// ✅ Add documents
export async function addToChroma(chunks) {
    await collection.add({
        ids: chunks.map((_, i) => `id_${Date.now()}_${i}`),
        documents: chunks.map(c => c.text),
        embeddings: chunks.map(c => c.embedding),
        metadatas: chunks.map(c => ({
            source: c.source || "unknown"
        }))
    });
}

// ✅ Query (THIS replaces your loop)
export async function queryChroma(queryEmbedding) {
    const result = await collection.query({
        queryEmbeddings: [queryEmbedding],
        nResults: 5
    });

    return result.documents[0]; // top chunks
}