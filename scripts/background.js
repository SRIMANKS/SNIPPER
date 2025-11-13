const DEFAULT_SAVE_SUBFOLDER = "QuickSnips";
const OFFSCREEN_DOCUMENT_PATH = "/scripts/offscreen.html";
const AI_WORKER_PATH = "/dist/transformer-worker.mjs"; // Path to your new AI worker

// --- NEW GLOBAL VARS ---
let aiWorker = null;
let currentEmbeddingJobId = null; // Track the ID of the image being processed

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (
    sender.tab &&
    message.action === "captureSelectedArea" &&
    message.coords
  ) {
    handleCaptureRequest(message, sender.tab);
    return true; // Indicate async response possible
  }
  if (message.action === "embeddingsReady") {
    const { id, embeddings, dims } = message.payload;
    console.log(`Received embeddings for ${id} from offscreen doc.`);
    // Now update IndexedDB
    updateIndexedDBWithEmbeddings(id, embeddings, dims);
    return true;
  } else if (message.action === "textEmbeddingsReady") {
    // Forward text embeddings to the popup/options page
    // This will be handled by a pending promise in options.js
    return true;
  } else if (sender.tab && message.action === "captureCancelled") {
    // Capture cancelled by user; no logging to keep background quiet
  }
  return false;
});

async function handleCaptureRequest(message, senderTab) {
  const start =
    typeof performance !== "undefined" && performance.now
      ? performance.now()
      : Date.now();
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(null, {
      format: "png",
    });

    const { saveSubfolder } = await chrome.storage.sync.get({
      saveSubfolder: DEFAULT_SAVE_SUBFOLDER,
    });

    // Call the function to handle cropping via offscreen document
    await processImageWithOffscreen(
      dataUrl,
      message.coords,
      saveSubfolder,
      message.url,
      message.scrollPercentage
    );

    // Log only the elapsed time for processing the image
    const end =
      typeof performance !== "undefined" && performance.now
        ? performance.now()
        : Date.now();
    const elapsed = Math.round(end - start);
    console.log(`Image processed in ${elapsed} ms`);
  } catch (error) {
    console.error(
      `Error capturing visible tab (Originating Tab ID: ${senderTab.id}):`,
      error
    );
  }
}

// --- Process Image via Offscreen Document ---
async function processImageWithOffscreen(
  dataUrl,
  coords,
  saveSubfolder,
  url,
  scrollPercentage
) {
  await setupOffscreenDocument(OFFSCREEN_DOCUMENT_PATH);

  try {
    const response = await chrome.runtime.sendMessage({
      action: "cropImageOffscreen",
      dataUrl: dataUrl,
      coords: coords,
    });

    if (response && response.success) {
      await saveImageToStorage(
        response.croppedDataUrl,
        saveSubfolder,
        url,
        scrollPercentage,
        response.ocrText
      );
    } else {
      console.error(
        "Cropping failed or response was invalid:",
        response?.error
      );
    }
  } catch (error) {
    console.error("Error sending message to offscreen document:", error);
  }
}

// --- Save to IndexedDB (Extension Storage) ---
async function saveImageToStorage(
  dataUrl,
  saveSubfolder,
  url,
  scrollPercentage,
  ocrText
) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `snip_${timestamp}.png`;

  const imageData = {
    id: timestamp, // This ID is crucial
    filename: filename,
    folder: saveSubfolder || "QuickSnips",
    dataUrl: dataUrl,
    timestamp: Date.now(),
    date: new Date().toLocaleString(),
    url: url,
    scrollPercentage: scrollPercentage,
    ocrText: ocrText,
    embeddings: null, // Add a field for embeddings
  };

  try {
    // Step 1: Save the initial image data
    await chrome.runtime.sendMessage({
      action: "saveToIndexedDB",
      imageData: imageData,
    });

    // Step 2: Show notification
    chrome.notifications.create({
      type: "basic",
      iconUrl: chrome.runtime.getURL("images/icon128.png"), // Use a valid icon path
      title: "✅ Screenshot Saved",
      message: `Saved to ${imageData.folder}`,
      priority: 0,
      silent: true,
    });

    // --- NEW ---
    // Step 3: Asynchronously request embeddings for the saved image
    // This is "fire and forget" - it won't block the save
    requestImageEmbeddings(imageData);
    // ---------
  } catch (error) {
    console.error("Failed to save image:", error);
  }
}

// --- NEW: Function to get or create the AI worker ---

// --- NEW: Function to request embeddings ---
async function requestImageEmbeddings(imageData) {
  // We don't need the worker queue logic here anymore,
  // the offscreen doc can handle it.

  try {
    // Ensure the offscreen document is running
    await setupOffscreenDocument(OFFSCREEN_DOCUMENT_PATH);

    console.log(`Requesting embeddings for ${imageData.id} via offscreen...`);

    // Send a message to the offscreen document
    chrome.runtime.sendMessage({
      action: "getEmbeddingsOffscreen",
      payload: {
        id: imageData.id,
        dataUrl: imageData.dataUrl,
      },
    });
  } catch (error) {
    console.error("Failed to post 'getEmbeddingsOffscreen' message:", error);
  }
}

// --- NEW: Function to update IndexedDB with embeddings ---
async function updateIndexedDBWithEmbeddings(imageId, embeddings, dims) {
  try {
    await setupOffscreenDocument(OFFSCREEN_DOCUMENT_PATH);
    await chrome.runtime.sendMessage({
      action: "updateImageEmbeddings",
      payload: {
        id: imageId,
        embeddings: embeddings,
        dims: dims,
      },
    });
    console.log(`Successfully updated embeddings for image: ${imageId}`);
  } catch (error) {
    console.error(`Failed to update embeddings for ${imageId}:`, error);
  }
}

let creatingOffscreen;

async function hasOffscreenDocument(path) {
  const offscreenUrl = chrome.runtime.getURL(path);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [offscreenUrl],
  });
  return contexts.length > 0;
}

async function setupOffscreenDocument(path) {
  if (await hasOffscreenDocument(path)) {
    return;
  }
  if (creatingOffscreen) {
    await creatingOffscreen;
  } else {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: path,
      reasons: [chrome.offscreen.Reason.DOM_PARSER],
      justification: "Image cropping requires canvas DOM APIs",
    });
    try {
      await creatingOffscreen;
    } catch (error) {
      console.error("Failed to create offscreen document:", error);
    } finally {
      creatingOffscreen = null;
    }
  }
}

// --- Other parts (Options page listener, install listener) ---
// (Remain the same)
chrome.action.onClicked.addListener((tab) => {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    // Installed: no log
  } else if (details.reason === "update") {
    // Updated: no log
  }
});

async function initializeWebGPU() {
  if (!navigator.gpu) {
    console.warn("WebGPU not supported in this browser.");
    return;
  }

  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    console.warn("No GPU adapter found.");
    return;
  }

  const device = await adapter.requestDevice();
}

initializeWebGPU();
