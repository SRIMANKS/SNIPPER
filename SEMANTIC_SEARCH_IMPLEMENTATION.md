# Semantic Search Implementation

## Overview
This document describes the semantic search implementation for the Quick Snipper Chrome extension. The system uses CLIP (Contrastive Language-Image Pre-training) embeddings to enable searching for images using natural language queries.

## Architecture

### 1. Vector Store (offscreen.js)
A custom `VectorStore` class manages image embeddings in memory for fast similarity search:

```javascript
class VectorStore {
  - add(id, embeddings, dims): Add image embeddings
  - remove(id): Remove image embeddings
  - cosineSimilarity(vecA, vecB): Calculate cosine similarity
  - findSimilar(queryEmbeddings, topK): Find most similar images
}
```

**Key Features:**
- Uses `Map` data structure for O(1) lookups
- Stores embeddings as Float32Array for memory efficiency
- Implements cosine similarity for vector comparison
- Returns top K most similar results sorted by similarity score

### 2. Embedding Generation

#### Image Embeddings (background.js → offscreen.js)
When a new screenshot is captured:
1. Image is saved to IndexedDB without embeddings
2. Async request sent to offscreen document for embedding generation
3. CLIP vision model processes the image
4. Embeddings are updated in IndexedDB and vector store

#### Text Embeddings (options.js → offscreen.js)
When user types a search query:
1. Text query sent to offscreen document
2. CLIP text model generates embeddings
3. Embeddings returned to options page
4. Used for similarity search against image embeddings

### 3. Search Flow

```
User Input (options.js)
    ↓ (debounced 500ms)
    ↓ 
[Length < 3 chars] → Basic text search (URL, folder, OCR)
    ↓
[Length ≥ 3 chars] → Semantic search:
    ↓
1. Generate text embeddings (transformer-worker.mjs)
    ↓
2. Calculate cosine similarity with all image embeddings
    ↓
3. Filter results (similarity > 0.2)
    ↓
4. Sort by similarity score
    ↓
5. Display results
```

### 4. Vector Store Updates

**On Image Add:**
- Image saved to IndexedDB
- Embeddings generated asynchronously
- Vector store updated when embeddings ready

**On Image Delete:**
- Image removed from IndexedDB
- Corresponding entry removed from vector store

**On Page Load:**
- All images loaded from IndexedDB
- Vector store populated with existing embeddings
- Lazy loading ensures fast initial page load

## Performance Optimizations

1. **Debouncing**: 500ms delay prevents excessive API calls during typing
2. **In-Memory Store**: Vector store keeps embeddings in RAM for instant lookup
3. **Async Processing**: Embedding generation doesn't block UI
4. **Threshold Filtering**: Only shows images with similarity > 0.2
5. **Float32Array**: Reduces memory footprint compared to regular arrays
6. **Top-K Results**: Limits search to most relevant results

## Cosine Similarity Formula

For vectors A and B:

```
similarity = (A · B) / (||A|| × ||B||)
```

Where:
- A · B = dot product
- ||A|| = magnitude of vector A
- ||B|| = magnitude of vector B

Result ranges from -1 to 1 (higher = more similar)

## User Experience

1. **Search Bar Animation**: Visual feedback during semantic search
2. **Fallback to Basic Search**: If semantic search fails or finds no results
3. **Minimum 3 Characters**: Prevents unnecessary processing for short queries
4. **Smart Results**: Combines semantic understanding with exact text matching

## File Changes

### Modified Files:
1. **scripts/offscreen.js**
   - Added VectorStore class
   - Updated saveToIndexedDB to populate vector store
   - Updated deleteImage to remove from vector store
   - Updated getAllImages to load vector store
   - Added updateImageEmbeddings function
   - Added text embedding request handler
   - Added searchSimilarImages handler
   - Updated AI worker message handler for text embeddings

2. **scripts/background.js**
   - Updated message listener for textEmbeddingsReady
   - Fixed updateIndexedDBWithEmbeddings to use correct action name

3. **popup/options.js**
   - Added semantic search functions
   - Updated search bar event handler with debouncing
   - Added performSemanticSearch function
   - Added getTextEmbeddings function
   - Added performBasicSearch function (fallback)

4. **popup/options.css**
   - Added searching animation for search bar
   - Visual feedback during embedding generation

5. **popup/options.html**
   - Updated search placeholder text

## Dependencies

- **Transformers.js**: CLIP model for embeddings
- **ONNX Runtime**: Model inference
- **IndexedDB**: Persistent storage
- **Chrome Offscreen API**: Background processing

## Future Enhancements

1. **Caching**: Cache text embeddings for common queries
2. **Filters**: Add date range, folder, or similarity threshold filters
3. **Batch Processing**: Process multiple images simultaneously
4. **Progressive Loading**: Load and display results as they're found
5. **Query Expansion**: Use synonyms or related terms for better results
6. **Relevance Feedback**: Learn from user clicks to improve results
