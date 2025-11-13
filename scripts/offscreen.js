const workerPath = "../dist/worker.min.js";
const corePath = "../dist/tesseract-core.wasm.js";
const langPath = "../dist/";

let tesseractWorker = null;

async function getTesseractWorker() {
  if (tesseractWorker) {
    return tesseractWorker;
  }

  const worker = await Tesseract.createWorker("eng", 1, {
    workerPath: workerPath,
    corePath: corePath,
    langPath: langPath,
    // Removed verbose logger
    workerBlobURL: false,
    gzip: false,
    errorHandler: (err) => {
      console.error("Tesseract Worker Error:", err);
    },
  });

  tesseractWorker = worker;
  return worker;
}

// ----------------------------------------

// Listen for messages from the background script
chrome.runtime.onMessage.addListener(handleMessages);

function handleMessages(message, sender, sendResponse) {
  if (
    message.action === "cropImageOffscreen" &&
    message.dataUrl &&
    message.coords
  ) {
    cropImageWithDOM(message.dataUrl, message.coords)
      .then(({ croppedDataUrl, ocrText }) => {
        sendResponse({
          success: true,
          croppedDataUrl: croppedDataUrl,
          ocrText: ocrText,
        });
      })
      .catch((error) => {
        console.error("Offscreen cropping failed:", error);
        sendResponse({
          success: false,
          error: error.message || "Unknown error during offscreen cropping",
        });
      });
    return true;
  } else if (message.action === "getEmbeddingsOffscreen") {
    if (currentEmbeddingJobId) {
      console.warn(
        `Offscreen: Already processing ${currentEmbeddingJobId}. Skipping request for ${message.payload.id}.`
      );
      return;
    }

    try {
      const worker = getAiWorker();
      currentEmbeddingJobId = message.payload.id;
      embeddingJobStartTime = performance.now(); // <-- Start timer
      worker.postMessage({
        type: "GET_IMAGE_EMBEDDINGS",
        payload: {
          image: message.payload.dataUrl,
        },
      });
    } catch (e) {
      console.error("Offscreen: Failed to post to AI worker", e);
      currentEmbeddingJobId = null;
      embeddingJobStartTime = null; // <-- Clear timer on error
    }
    return false; // Fire-and-forget, no async response
  } else if (message.action === "saveToIndexedDB" && message.imageData) {
    saveToIndexedDB(message.imageData)
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((error) => {
        console.error("Offscreen IndexedDB save failed:", error);
        sendResponse({
          success: false,
          error: error.message || "Unknown error during IndexedDB save",
        });
      });
    return true;
  } else if (message.action === "getAllImages") {
    search_text = message.payload.search_text;
    filter = message.payload.filter;
    console.log(
      "Offscreen: getAllImages with search_text:",
      search_text,
      "filter:",
      filter
    );
    getAllImages(search_text, filter)
      .then((images) => {
        sendResponse({ success: true, images: images });
      })
      .catch((error) => {
        console.error("Offscreen getAllImages failed:", error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  } else if (message.action === "getTextEmbeddings") {
    // Generate text embeddings for search
    const worker = getAiWorker();
    const requestId = message.payload.requestId || "search_query";

    // Store the request ID to match with response
    currentTextEmbeddingRequestId = requestId;

    worker.postMessage({
      type: "GET_TEXT_EMBEDDINGS",
      payload: {
        texts: [message.payload.text],
      },
    });

    return false; // Will respond via worker onmessage
  } else if (message.action === "searchSimilarImages") {
    // Search using text embeddings
    try {
      const { queryEmbeddings, topK } = message.payload;
      const similarImages = vectorStore.findSimilar(
        queryEmbeddings,
        topK || 20
      );
      sendResponse({ success: true, results: similarImages });
    } catch (e) {
      console.error("Offscreen: Failed to search similar images", e);
      sendResponse({ success: false, error: e.message });
    }
    return true;
  } else if (message.action === "updateImageEmbeddings") {
    // Update embeddings for an existing image
    updateImageEmbeddings(
      message.payload.id,
      message.payload.embeddings,
      message.payload.dims
    )
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((error) => {
        console.error("Offscreen updateImageEmbeddings failed:", error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  } else if (message.action === "deleteImage" && message.id) {
    deleteImage(message.id)
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((error) => {
        console.error("Offscreen deleteImage failed:", error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  } else if (message.action === "deleteAllImage") {
    // Delete all images from IndexedDB and clear vector store
    openDB()
      .then((db) => {
        const tx = db.transaction("images", "readwrite");
        tx.objectStore("images").clear();
        return tx.complete;
      })
      .then(() => {
        vectorStore.clear();
        sendResponse({ success: true });
      })
      .catch((error) => {
        console.error("Offscreen deleteAllImage failed:", error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }
}

// --- Image Cropping Logic (Now using DOM APIs available here) ---
function cropImageWithDOM(dataUrl, coords) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      const startTime = performance.now(); // Start timer for processing

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");

      const dpr = coords.devicePixelRatio || 1;
      const cropX = coords.x * dpr;
      const cropY = coords.y * dpr;
      const cropWidth = coords.width * dpr;
      const cropHeight = coords.height * dpr;

      if (cropWidth <= 0 || cropHeight <= 0) {
        return reject(
          new Error(`Invalid crop dimensions: W=${cropWidth}, H=${cropHeight}`)
        );
      }
      if (
        cropX < 0 ||
        cropY < 0 ||
        cropX + cropWidth > img.width + 1 ||
        cropY + cropHeight > img.height + 1
      ) {
        console.warn(
          "Crop coordinates might be slightly out of bounds, attempting anyway."
        );
      }

      canvas.width = cropWidth;
      canvas.height = cropHeight;

      try {
        ctx.drawImage(
          img,
          cropX,
          cropY,
          cropWidth,
          cropHeight,
          0,
          0,
          cropWidth,
          cropHeight
        );
        const croppedDataUrl = canvas.toDataURL("image/png");

        try {
          const result = await getTesseractWorker().then((worker) =>
            worker.recognize(croppedDataUrl)
          );

          const endTime = performance.now();
          console.log(
            `Offscreen: Cropped and OCR'd image in ${Math.round(
              endTime - startTime
            )} ms.`
          );

          resolve({ croppedDataUrl, ocrText: result.data?.text });
        } catch (ocrError) {
          console.error("Offscreen: OCR process failed:", ocrError);
          return reject(new Error(`OCR process failed. + ${ocrError}`));
        }
      } catch (drawError) {
        console.error(
          "Offscreen: Error during canvas drawImage or OCR:",
          drawError
        );
        reject(new Error(`Failed to draw image or run OCR. + ${drawError}`));
      }
    };
    img.onerror = (e) => {
      console.error("Offscreen: Error loading image data URL:", e);
      reject(new Error("Failed to load image data URL in offscreen document"));
    };
    img.src = dataUrl;
  });
}

// --- NEW AI WORKER LOGIC ---
let aiWorker = null;
let currentEmbeddingJobId = null;
let embeddingJobStartTime = null; // <-- Timer variable
let currentTextEmbeddingRequestId = null; // For text embedding requests

function getAiWorker() {
  if (aiWorker) {
    return aiWorker;
  }

  try {
    aiWorker = new Worker("/dist/transformer-worker.mjs", { type: "module" });
  } catch (e) {
    console.error("Offscreen: Failed to create AI worker:", e);
    throw e;
  }

  aiWorker.onmessage = (event) => {
    const { type, embeddings, dims, status, error } = event.data;

    if (type === "STATUS") {
      // console.log("AI Worker Status:", status);
    } else if (type === "IMAGE_EMBEDDINGS_RESULT") {
      if (!currentEmbeddingJobId) return;

      // --- Start of new logging ---
      const endTime = performance.now();
      if (embeddingJobStartTime) {
        console.log(
          `Offscreen: Generated embeddings for ${currentEmbeddingJobId} in ${Math.round(
            endTime - embeddingJobStartTime
          )} ms.`
        );
      }
      // --- End of new logging ---

      chrome.runtime.sendMessage({
        action: "embeddingsReady",
        payload: {
          id: currentEmbeddingJobId,
          embeddings: embeddings,
          dims: dims,
        },
      });
      currentEmbeddingJobId = null;
      embeddingJobStartTime = null; // <-- Clear timer
    } else if (type === "TEXT_EMBEDDINGS_RESULT") {
      // Handle text embeddings for search
      console.log("Offscreen: Received text embeddings for search");
      chrome.runtime.sendMessage({
        action: "textEmbeddingsReady",
        payload: {
          embeddings: embeddings,
          dims: dims,
        },
      });
    } else if (type === "ERROR") {
      console.error("Offscreen: AI Worker Error:", error);
      currentEmbeddingJobId = null;
      embeddingJobStartTime = null; // <-- Clear timer on error
    }
  };
  return aiWorker;
}

// --- Vector Store for Fast Similarity Search ---
class VectorStore {
  constructor() {
    this.vectors = new Map(); // id -> { embeddings: Float32Array, dims: number }
  }

  add(id, embeddings, dims) {
    this.vectors.set(id, {
      embeddings: new Float32Array(Object.values(embeddings)),
      dims: dims,
    });
  }

  remove(id) {
    this.vectors.delete(id);
  }

  has(id) {
    return this.vectors.has(id);
  }

  // Cosine similarity between two vectors
  cosineSimilarity(vecA, vecB) {
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < vecA.length; i++) {
      dotProduct += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }

    const denominator = Math.sqrt(normA) * Math.sqrt(normB);
    if (denominator === 0 || isNaN(denominator)) {
      return 0;
    }

    const similarity = dotProduct / denominator;
    return isNaN(similarity) ? 0 : similarity;
  }

  // Find top K most similar images
  findSimilar(queryEmbeddings, topK = 10) {
    const similarities = [];

    // Convert object format {"0": val, "1": val, ...} to Float32Array
    const queryVec = new Float32Array(Object.values(queryEmbeddings));

    for (const [id, data] of this.vectors) {
      const similarity = this.cosineSimilarity(queryVec, data.embeddings);
      similarities.push({ id, similarity });
    }

    // Sort by similarity (descending) and return top K
    similarities.sort((a, b) => b.similarity - a.similarity);
    return similarities.slice(0, topK);
  }

  clear() {
    this.vectors.clear();
  }

  size() {
    return this.vectors.size;
  }
}

// Global vector store instance
const vectorStore = new VectorStore();

// --- IndexedDB Storage Functions ---
const DB_NAME = "QuickSnipperDB";
const DB_VERSION = 1;
const STORE_NAME = "screenshots";

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const objectStore = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        objectStore.createIndex("timestamp", "timestamp", { unique: false });
        objectStore.createIndex("folder", "folder", { unique: false });
      }
    };
  });
}

function saveToIndexedDB(imageData) {
  return new Promise(async (resolve, reject) => {
    try {
      const db = await openDB();
      const transaction = db.transaction([STORE_NAME], "readwrite");
      const objectStore = transaction.objectStore(STORE_NAME);
      const request = objectStore.add(imageData);
      request.onsuccess = () => {
        // Add to vector store if embeddings exist
        if (imageData.embeddings && imageData.embeddingsDims) {
          vectorStore.add(
            imageData.id,
            imageData.embeddings,
            imageData.embeddingsDims
          );
          console.log(`Added image ${imageData.id} to vector store`);
        }
        resolve();
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => db.close();
    } catch (error) {
      reject(error);
    }
  });
}

function getAllImages(search_text, filter) {
  return new Promise(async (resolve, reject) => {
    try {
      const db = await openDB();
      const transaction = db.transaction([STORE_NAME], "readonly");
      const objectStore = transaction.objectStore(STORE_NAME);
      const request = objectStore.getAll();
      request.onsuccess = () => {
        let images = request.result;

        // Load all embeddings into vector store if not already loaded
        for (const img of images) {
          if (
            img.embeddings &&
            img.embeddingsDims &&
            !vectorStore.has(img.id)
          ) {
            vectorStore.add(img.id, img.embeddings, img.embeddingsDims);
          }
        }

        // If semantic search is requested
        if (filter === "semantic" && search_text && search_text.trim() !== "") {
          // Return images as-is, semantic search will be done after text embeddings
          images.sort((a, b) => b.timestamp - a.timestamp);
          resolve(images);
        } else {
          // Regular sorting
          images.sort((a, b) => b.timestamp - a.timestamp);
          resolve(images);
        }
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => db.close();
    } catch (error) {
      reject(error);
    }
  });
}

function deleteImage(id) {
  return new Promise(async (resolve, reject) => {
    try {
      const db = await openDB();
      const transaction = db.transaction([STORE_NAME], "readwrite");
      const objectStore = transaction.objectStore(STORE_NAME);
      const request = objectStore.delete(id);
      request.onsuccess = () => {
        // Remove from vector store
        vectorStore.remove(id);
        console.log(`Removed image ${id} from vector store`);
        resolve();
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => db.close();
    } catch (error) {
      reject(error);
    }
  });
}

function updateImageEmbeddings(id, embeddings, dims) {
  return new Promise(async (resolve, reject) => {
    try {
      const db = await openDB();
      const transaction = db.transaction([STORE_NAME], "readwrite");
      const objectStore = transaction.objectStore(STORE_NAME);

      // Get the existing image
      const getRequest = objectStore.get(id);

      getRequest.onsuccess = () => {
        const imageData = getRequest.result;
        if (imageData) {
          // Update with embeddings
          imageData.embeddings = embeddings;
          imageData.embeddingsDims = dims;

          const putRequest = objectStore.put(imageData);
          putRequest.onsuccess = () => {
            // Add/update in vector store
            vectorStore.add(id, embeddings, dims);
            console.log(`Updated embeddings for image ${id} in vector store`);
            resolve();
          };
          putRequest.onerror = () => reject(putRequest.error);
        } else {
          reject(new Error(`Image with id ${id} not found`));
        }
      };

      getRequest.onerror = () => reject(getRequest.error);
      transaction.oncomplete = () => db.close();
    } catch (error) {
      reject(error);
    }
  });
}
