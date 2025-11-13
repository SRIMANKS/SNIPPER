// --- Gallery Logic ---
let allImages = [];
let currentImageId = null;
let user_input_string = "";
let filter = "";
let searchTimeout = null;
let pendingTextEmbeddingsListener = null;

document.addEventListener('DOMContentLoaded', () => {
  loadGallery();
  
  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) refreshBtn.addEventListener('click', () => loadGallery());
  
  const clearAllBtn = document.getElementById('clearAllBtn');
  if (clearAllBtn) clearAllBtn.addEventListener('click', () => window.clearAll());
  
  const modal = document.getElementById('modal');
  const modalClose = document.getElementById('modal-close');
  
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target.id === 'modal') {
        closeModal();
      }
    });
  }
  
  if (modalClose) {
    modalClose.addEventListener('click', closeModal);
  }

  const searchBar = document.getElementById('search-bar');
  if (searchBar) {
    searchBar.addEventListener('input', (e) => {
      const searchTerm = e.target.value.trim();
      
      // Clear previous timeout
      if (searchTimeout) {
        clearTimeout(searchTimeout);
      }
      
      // Debounce search by 500ms
      searchTimeout = setTimeout(async () => {
        if (searchTerm === '') {
          // No search term, show all images
          displayGallery(allImages);
        } else if (searchTerm.length < 3) {
          // Too short for semantic search, do basic text filtering
          performBasicSearch(searchTerm);
        } else {
          // Perform semantic search
          await performSemanticSearch(searchTerm);
        }
      }, 500);
    });
  }
});

async function loadGallery() {
  const gallery = document.getElementById('gallery');
  gallery.innerHTML = '<div class="loading">Loading screenshots...</div>';
  try {
    await setupOffscreenDocument();
    const response = await chrome.runtime.sendMessage({ action: 'getAllImages', payload: {
      search_text: user_input_string,
      filter: filter
    } });

    if (response && response.success && response.images) {
      allImages = response.images;
      displayGallery(allImages);
    } else {
      throw new Error(response?.error || 'Failed to load images');
    }
  } catch (error) {
    console.error('Error loading gallery:', error);
    gallery.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">⚠️</div>
        <p>Failed to load screenshots</p>
        <p style="font-size: 12px; margin-top: 8px;">${error.message}</p>
      </div>
    `;
  }
}

function displayGallery(images) {
  console.log(images,"images");
  const gallery = document.getElementById('gallery');
  
  if (images.length === 0) {
    gallery.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🖼️</div>
        <h2>No screenshots yet</h2>
        <p>Press Shift twice on any page to start snipping!</p>
      </div>
    `;
    return;
  }
  
  gallery.innerHTML = images.map(img => `
    <div class="gallery-item" data-id="${img.id}">
      <img src="${img.dataUrl}" alt="${img.filename}" class="gallery-thumb">
      <div class="actions">
        <button class="action-btn action-copy" title="Copy" data-id="${img.id}"></button>
        <button class="action-btn action-delete" title="Delete" data-id="${img.id}"></button>
      </div>
      <div class="timestamp">${getSemanticTime(img.timestamp)}</div>
    </div>
  `).join('');

  // Attach event listeners
  gallery.querySelectorAll('.gallery-item').forEach(el => {
    const id = el.getAttribute('data-id');
    const thumb = el.querySelector('.gallery-thumb');
    if (thumb) {
      thumb.addEventListener('click', (e) => {
        e.stopPropagation();
        viewFullSize(id);
      });
    }
  });
  
  gallery.querySelectorAll('.action-copy').forEach(el => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = e.currentTarget.getAttribute('data-id');
      await copyToClipboard(id);
    });
  });
  
  gallery.querySelectorAll('.action-delete').forEach(el => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = e.currentTarget.getAttribute('data-id');
      await deleteScreenshot(id);
    });
  });
}

window.viewFullSize = function(id) {
  const img = allImages.find(i => i.id === id);
  if (!img) return;
  
  currentImageId = id;
  
  // Set image
  const modalImage = document.getElementById('modal-image');
  modalImage.src = img.dataUrl.croppedDataUrl || img.dataUrl;
  
  // Set metadata
  const modalUrl = document.getElementById('modal-url');
  modalUrl.href = img.url;
  modalUrl.textContent = img.url;
  
  const modalDate = document.getElementById('modal-date');
  modalDate.textContent = new Date(img.timestamp).toLocaleString();
  
  // Handle OCR text
  const ocrContainer = document.getElementById('modal-ocr-container');
  const ocrText = document.getElementById('modal-ocr');
  if (img.ocrText) {
    ocrContainer.style.display = 'block';
    ocrText.textContent = img.ocrText;
  } else {
    ocrContainer.style.display = 'none';
  }
  
  // Setup modal action buttons
  const takeMeBtn = document.getElementById('modal-take-me');
  const downloadBtn = document.getElementById('modal-download');
  const copyBtn = document.getElementById('modal-copy');
  const deleteBtn = document.getElementById('modal-delete');
  
  // Remove old listeners and add new ones
  takeMeBtn.replaceWith(takeMeBtn.cloneNode(true));
  downloadBtn.replaceWith(downloadBtn.cloneNode(true));
  copyBtn.replaceWith(copyBtn.cloneNode(true));
  deleteBtn.replaceWith(deleteBtn.cloneNode(true));
  
  document.getElementById('modal-take-me').addEventListener('click', () => takeMeToWebsite(img));
  document.getElementById('modal-download').addEventListener('click', () => downloadImage(id));
  document.getElementById('modal-copy').addEventListener('click', () => copyToClipboard(id));
  document.getElementById('modal-delete').addEventListener('click', async () => {
    await deleteScreenshot(id);
    closeModal();
  });
  
  // Show modal
  document.getElementById('modal').classList.add('active');
}

window.closeModal = function() {
  document.getElementById('modal').classList.remove('active');
  currentImageId = null;
}

window.takeMeToWebsite = async function(img) {
  try {
    // Get the scroll position if stored
    const scrollY = img.scrollY || 0;
    
    // Create or update a tab with the URL
    const tabs = await chrome.tabs.query({ url: img.url });
    
    if (tabs.length > 0) {
      // Tab already exists, switch to it
      await chrome.tabs.update(tabs[0].id, { active: true });
      await chrome.windows.update(tabs[0].windowId, { focused: true });
      
      // Scroll to position
      await chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        func: (y) => window.scrollTo(0, y),
        args: [scrollY]
      });
    } else {
      // Create new tab
      const newTab = await chrome.tabs.create({ url: img.url, active: true });
      
      // Wait for page to load and scroll
      chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
        if (tabId === newTab.id && info.status === 'complete') {
          chrome.scripting.executeScript({
            target: { tabId: newTab.id },
            func: (y) => window.scrollTo(0, y),
            args: [scrollY]
          });
          chrome.tabs.onUpdated.removeListener(listener);
        }
      });
    }
    
    // Close the modal
    closeModal();
  } catch (error) {
    console.error('Failed to navigate:', error);
    alert('Failed to navigate to the website: ' + error.message);
  }
}

// window.downloadImage = async function(id) {
//   const img = allImages.find(i => i.id === id);
//   if (!img) return;
//   try {
//     const dataUrl = img.dataUrl.croppedDataUrl || img.dataUrl;
//     const response = await fetch(dataUrl);
//     const blob = await response.blob();
//     const url = URL.createObjectURL(blob);
//     const link = document.createElement('a');
//     link.href = url;
//     link.download = img.filename;
//     document.body.appendChild(link);
//     link.click();
//     link.remove();
//     setTimeout(() => URL.revokeObjectURL(url), 0);
//   } catch (error) {
//     console.error('Download failed:', error);
//     alert('Download failed: ' + error.message);
//   }
// }

window.copyToClipboard = async function(id) {
  const img = allImages.find(i => i.id === id);
  if (!img) return;
  try {
    const dataUrl = img.dataUrl.croppedDataUrl || img.dataUrl;
    if (typeof ClipboardItem === 'function' && navigator.clipboard && navigator.clipboard.write) {
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob })
      ]);
      
      // Show temporary success message
      const btn = event?.target;
      if (btn) {
        const originalText = btn.textContent;
        btn.textContent = '✓ Copied!';
        btn.style.background = '#10b981';
        setTimeout(() => {
          btn.textContent = originalText;
          btn.style.background = '';
        }, 2000);
      }
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(dataUrl);
      alert('Image format copy not supported; copied data URL text instead.');
    } else {
      throw new Error('Clipboard API not available');
    }
  } catch (error) {
    console.error('Copy failed:', error);
    alert('Failed to copy to clipboard: ' + error.message);
  }
}

window.deleteScreenshot = async function(id) {
  if (!confirm('Delete this screenshot?')) return;
  try {
    await setupOffscreenDocument();
    const response = await chrome.runtime.sendMessage({ action: 'deleteImage', id: id });
    if (response && response.success) {
      allImages = allImages.filter(img => img.id !== id);
      displayGallery(allImages);
    } else {
      throw new Error(response?.error || 'Failed to delete');
    }
  } catch (error) {
    console.error('Delete failed:', error);
    alert('Delete failed: ' + error.message);
  }
}

window.clearAll = async function() {
  if (!confirm(`Delete all ${allImages.length} screenshots? This cannot be undone.`)) return;
  try {
    await setupOffscreenDocument();
    await chrome.runtime.sendMessage({ action: 'deleteAllImage' });
    allImages = [];
    displayGallery(allImages);
  } catch (error) {
    console.error('Clear all failed:', error);
    alert('Failed to clear all: ' + error.message);
  }
}

function getSemanticTime(timestamp) {
  const now = Date.now();
  const diff = now - timestamp;
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30);
  const years = Math.floor(days / 365);

  if (seconds < 60) return 'Just now';
  if (minutes < 2) return '1 minute ago';
  if (minutes < 60) return `${minutes} minutes ago`;
  if (hours < 2) return '1 hour ago';
  if (hours < 24) return `${hours} hours ago`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (weeks === 1) return '1 week ago';
  if (weeks < 4) return `${weeks} weeks ago`;
  if (months === 1) return '1 month ago';
  if (months < 12) return `${months} months ago`;
  if (years === 1) return '1 year ago';
  return `${years} years ago`;
}

async function setupOffscreenDocument() {
  const OFFSCREEN_DOCUMENT_PATH = '/scripts/offscreen.html';
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [offscreenUrl]
  });
  if (contexts.length > 0) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_DOCUMENT_PATH,
    reasons: [chrome.offscreen.Reason.DOM_PARSER],
    justification: 'Access IndexedDB for screenshot storage',
  });
}

function performBasicSearch(searchTerm) {
  const lowerSearchTerm = searchTerm.toLowerCase();
  const filteredImages = allImages.filter(img => {
    const urlMatch = img.url && img.url.toLowerCase().includes(lowerSearchTerm);
    const folderMatch = img.folder && img.folder.toLowerCase().includes(lowerSearchTerm);
    const dateMatch = img.date && img.date.toLowerCase().includes(lowerSearchTerm);
    const ocrMatch = img.ocrText && img.ocrText.toLowerCase().includes(lowerSearchTerm);
    return urlMatch || folderMatch || dateMatch || ocrMatch;
  });
  displayGallery(filteredImages);
}

async function performSemanticSearch(searchTerm) {
  try {
    await setupOffscreenDocument();
    
    // Show loading state
    const gallery = document.getElementById('gallery');
    const searchBar = document.getElementById('search-bar');
    searchBar.classList.add('searching');
    
    // Generate text embeddings for the search query
    const textEmbeddings = await getTextEmbeddings(searchTerm);

    console.log('Generated text embeddings for search term:', textEmbeddings);
    
    if (!textEmbeddings) {
      console.warn('Failed to generate text embeddings, falling back to basic search');
      performBasicSearch(searchTerm);
      searchBar.classList.remove('searching');
      return;
    }
    
    // Search for similar images using cosine similarity
    const response = await chrome.runtime.sendMessage({
      action: 'searchSimilarImages',
      payload: {
        queryEmbeddings: textEmbeddings,
        topK: 50 // Get top 50 similar images
      }
    });
    
    searchBar.classList.remove('searching');
    
    if (response && response.success && response.results) {
      // Show all images sorted by similarity in descending order

      console.log('Semantic search results:', response.results);
      
      // Sort all images by similarity score (descending)
      const sortedImages = response.results
        .map(result => {
          const img = allImages.find(i => i.id === result.id);
          return img ? { ...img, similarity: result.similarity } : null;
        })
        .filter(img => img !== null);
      
      console.log(`Displaying ${sortedImages.length} images sorted by similarity`);
      displayGallery(sortedImages);
    } else {
      console.error('Failed to search similar images:', response?.error);
      performBasicSearch(searchTerm);
    }
  } catch (error) {
    console.error('Semantic search error:', error);
    performBasicSearch(searchTerm);
    const searchBar = document.getElementById('search-bar');
    searchBar.classList.remove('searching');
  }
}

async function getTextEmbeddings(text) {
  return new Promise(async (resolve, reject) => {
    try {
      await setupOffscreenDocument();
      
      // Set up a one-time listener for the text embeddings response
      const messageListener = (message) => {
        if (message.action === 'textEmbeddingsReady') {
          chrome.runtime.onMessage.removeListener(messageListener);
          resolve(message.payload.embeddings);
        }
      };
      
      chrome.runtime.onMessage.addListener(messageListener);
      
      // Request text embeddings from offscreen document
      const response = await chrome.runtime.sendMessage({
        action: 'getTextEmbeddings',
        payload: {
          text: text,
          requestId: 'search_' + Date.now()
        }
      });
      
      // Set a timeout in case the response never comes
      setTimeout(() => {
        chrome.runtime.onMessage.removeListener(messageListener);
        reject(new Error('Text embeddings generation timeout'));
      }, 30000); // 30 second timeout
      
    } catch (error) {
      reject(error);
    }
  });
}
