const mongoose = require('mongoose');

async function run() {
  try {
    await mongoose.connect('mongodb://127.0.0.1:27017/docDB', { useNewUrlParser: true, useUnifiedTopology: true });
    const db = mongoose.connection.db;
    const coll = db.collection('documents');

    const total = await coll.countDocuments();
    const withChunks = await coll.countDocuments({ chunks: { $exists: true, $ne: [] } });
    console.log(JSON.stringify({ total_documents: total, documents_with_chunks: withChunks }));

    await mongoose.disconnect();
  } catch (err) {
    console.error('Error:', err.message || err);
    process.exit(1);
  }
}

run();
