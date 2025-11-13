import {
  env,
  AutoProcessor,
  CLIPVisionModelWithProjection,
  CLIPTextModelWithProjection,
  AutoTokenizer,
  RawImage,
} from "./transformers.js"; // Adjust this path if needed

// --- Environment Setup ---
// Disable telemetry and enable caching
env.telemetry = false;
env.useBrowserCache = true;
env.useFSCache = true;

// Configure ONNX backend
env.backends.onnx.wasm = {
  wasmPaths: {
    "ort-wasm-simd-threaded.jsep.wasm": "ort-wasm-simd-threaded.jsep.wasm",
    "ort-wasm-simd-threaded.jsep.mjs": "ort-wasm-simd-threaded.jsep.mjs",
  },
};

// --- Model Configuration ---
const MODEL_NAME = 'Xenova/clip-vit-base-patch32';

// --- Global Model Variables (Lazy-loaded) ---
let processor = null;
let tokenizer = null; // We need this separate for text
let vision_model = null;
let text_model = null;

/**
 * Loads all necessary CLIP models, processor, and tokenizer.
 * This function is idempotent (safe to call multiple times).
 */
async function loadModels() {
  // 1. Check if models are already loaded
  if (processor && tokenizer && vision_model && text_model) {
    self.postMessage({ type: "STATUS", message: "Models already loaded." });
    return;
  }

  self.postMessage({
    type: "STATUS",
    message: `Loading CLIP models (${MODEL_NAME})...`,
  });

  // 2. Configuration for model loading
  const modelConfig = {
    // We use the default (quantized) models, so no dtype specified
    progress_callback: (progress) => {
      if (progress.status === "downloading") {
        const percent = (progress.progress * 100).toFixed(2);
        self.postMessage({
          type: "DOWNLOAD_PROGRESS",
          file: progress.file,
          percent: percent,
          status: `Downloading ${progress.file} (${percent}%)`,
        });
      } else if (progress.status === "done") {
        self.postMessage({
          type: "DOWNLOAD_PROGRESS",
          file: progress.file,
          percent: 100,
          status: `Downloaded ${progress.file}`,
        });
      }
    },
  };

  // 3. Load all components
  try {
    // Load processor (for images) and tokenizer (for text)
    processor = await AutoProcessor.from_pretrained(MODEL_NAME, modelConfig);
    tokenizer = await AutoTokenizer.from_pretrained(MODEL_NAME, modelConfig);
    
    // Load the CLIP vision and text models
    vision_model = await CLIPVisionModelWithProjection.from_pretrained(MODEL_NAME, modelConfig);
    text_model = await CLIPTextModelWithProjection.from_pretrained(MODEL_NAME, modelConfig);

    self.postMessage({
      type: "STATUS",
      message: "All CLIP models loaded successfully.",
    });
  } catch (err) {
    console.error("Error loading models:", err);
    throw new Error("Failed to load models: " + err.message);
  }
}

/**
 * Generates embeddings for a given image.
 * @param {string | Blob} imageSource - The URL, Blob, or data URL of the image.
 * @returns {Promise<Object>} An object containing the image embeddings tensor.
 */
async function getImageEmbeddings(imageSource) {
  // Ensure models are loaded
  await loadModels();

  try {
    // 1. Read the image
    const image = await RawImage.read(imageSource);
    
    // 2. Process image with the processor
    const image_inputs = await processor(image);

    // 3. Compute embeddings using the vision model
    const output = await vision_model(image_inputs);
    
    // 4. Get the correct embedding output
    // For projection models, this is `image_embeds`
    let image_embeds = output.image_embeds; 

    // 5. Normalize for cosine similarity
    image_embeds = image_embeds.normalize(2, -1);
    
    return { image_embeds };
  } catch (error) {
    console.error("Error generating image embeddings:", error);
    throw error;
  }
}

/**
 * Generates embeddings for a given text or array of texts.
 * @param {string | string[]} texts - The text(s) to embed.
 * @returns {Promise<Object>} An object containing the text embeddings tensor.
 */
async function getTextEmbeddings(texts) {
  // Ensure models are loaded
  await loadModels();

  try {
    // 1. Tokenize the text using the separate tokenizer
    const textArray = Array.isArray(texts) ? texts : [texts];
    const text_inputs = tokenizer(textArray, { 
      padding: true, 
      truncation: true
    });

    // 2. Compute embeddings using the text model
    const output = await text_model(text_inputs);
    
    // 3. Get the correct embedding output
    // For projection models, this is `text_embeds`
    let text_embeds = output.text_embeds;

    // 4. Normalize for cosine similarity
    text_embeds = text_embeds.normalize(2, -1);
    
    return { text_embeds };
  } catch (error) {
    console.error("Error generating text embeddings:", error);
    throw error;
  }
}

// --- Web Worker Message Handler ---
// This acts as a dispatcher for our functions
self.onmessage = async (event) => {
  const { type, payload } = event.data;

  try {
    switch (type) {
      case "GET_IMAGE_EMBEDDINGS":
        if (!payload || !payload.image) {
          throw new Error("Payload must include an 'image' property.");
        }

        self.postMessage({
          type: "STATUS",
          message: "Generating image embeddings...",
        });
        const { image_embeds } = await getImageEmbeddings(payload.image);

        // Send the raw data and dimensions back
        self.postMessage({
          type: "IMAGE_EMBEDDINGS_RESULT",
          embeddings: image_embeds.data,
          dims: image_embeds.dims,
        });
        break;

      case "GET_TEXT_EMBEDDINGS":
        if (!payload || !payload.texts) {
          throw new Error("Payload must include a 'texts' property.");
        }

        self.postMessage({
          type: "STATUS",
          message: "Generating text embeddings...",
        });
        const { text_embeds } = await getTextEmbeddings(payload.texts);

        // Send the raw data and dimensions back
        self.postMessage({
          type: "TEXT_EMBEDDINGS_RESULT",
          embeddings: text_embeds.data,
          dims: text_embeds.dims,
        });
        break;

      default:
        console.warn("Unknown message type received:", type);
        self.postMessage({
          type: "ERROR",
          error: `Unknown message type: ${type}`,
        });
    }
  } catch (err) {
    console.error("Error in worker:", err);
    self.postMessage({ type: "ERROR", error: err.message });
  }
};