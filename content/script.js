(() => {
    // Ensure this setup runs only once per page load
    if (window.quickSnipperListenerAttached) {
      return;
    }
    window.quickSnipperListenerAttached = true;
  
    console.log("Quick Snipper content script injected. Listening for double Shift.");
  
    let lastShiftUpTime = 0;
    let shiftDown = false;
    const DOUBLE_PRESS_THRESHOLD = 350; // Milliseconds - adjust as needed
    let snippingInProgress = false; // Flag to prevent re-triggering while active
  
    // --- Double Shift Detection ---
    document.addEventListener('keydown', (event) => {
      // Ignore if modifier keys like Ctrl, Alt, Meta are also pressed with Shift
      if (event.key !== "Shift" || event.ctrlKey || event.altKey || event.metaKey) {
          // Reset on other key presses ONLY if shift isn't currently held down.
          // This allows Shift + other key combinations without breaking double shift.
          if (!shiftDown) {
              lastShiftUpTime = 0;
          }
          return;
      }
  
      // If Shift is already down (e.g., holding it), don't process as a new press
      if (shiftDown) {
          return;
      }
      shiftDown = true; // Mark Shift as pressed
  
      const now = performance.now(); // Use high-resolution timer
  
      // Check if this keydown is close enough to the last keyup
      if (now - lastShiftUpTime <= DOUBLE_PRESS_THRESHOLD) {
        // Double press detected!
        console.log("Double Shift detected!");
        lastShiftUpTime = 0; // Reset timer to prevent immediate re-trigger
        triggerSnipping();
      }
      // Don't update lastShiftUpTime here, wait for keyup
    }, true); // Use capture phase to potentially catch events earlier
  
    document.addEventListener('keyup', (event) => {
      if (event.key === "Shift") {
          shiftDown = false; // Mark Shift as released
          lastShiftUpTime = performance.now(); // Record time of release
      } else {
          // If another key is released while waiting for the second shift, reset.
          // This check might be too aggressive depending on desired behavior.
          // Consider removing if Shift+OtherKey then Shift should still work.
          // lastShiftUpTime = 0;
      }
    }, true); // Use capture phase
  
    // --- Snipping Process ---
    function triggerSnipping() {
      // Prevent starting a new snip if one is already active
      if (snippingInProgress) {
          console.log("Snipping already in progress, ignoring trigger.");
          return;
      }
      // Check if the active element is an input/textarea to avoid interfering with typing
       if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA' || document.activeElement.isContentEditable)) {
           console.log("Ignoring double Shift trigger inside an input field.");
           return;
       }
  
  
      console.log("Starting snipping process...");
      snippingInProgress = true; // Set flag
  
      // Inform background script (optional, useful for debugging or complex coordination)
      // chrome.runtime.sendMessage({ action: "triggerCaptureUI" });
  
      // Start the UI directly from the content script
      createOverlay();
    }
  
  
    // --- Overlay and Selection Logic (Mostly same as before) ---
    let startX, startY, endX, endY;
    let isDragging = false;
    let overlayDiv = null;
    let selectionDiv = null;
  
    function createOverlay() {
      // Check if overlay already exists (e.g., race condition)
      if (document.getElementById('qs-overlay')) return;
  
      overlayDiv = document.createElement('div');
      overlayDiv.id = 'qs-overlay';
      // Styles are applied via style.css now, but we can override or set dynamic ones here
      overlayDiv.style.position = 'fixed';
      overlayDiv.style.top = '0';
      overlayDiv.style.left = '0';
      overlayDiv.style.width = '100vw';
      overlayDiv.style.height = '100vh';
      overlayDiv.style.zIndex = '2147483646';
      overlayDiv.style.cursor = 'crosshair';
      // overlayDiv.style.backgroundColor = 'rgba(0, 0, 0, 0.3)'; // Defined in CSS
  
      selectionDiv = document.createElement('div');
      selectionDiv.id = 'qs-selection';
      // selectionDiv.style.border = '2px dashed #ff0000'; // Defined in CSS
      selectionDiv.style.position = 'absolute'; // Position is dynamic
      selectionDiv.style.zIndex = '2147483647';
      selectionDiv.style.pointerEvents = 'none';
      // selectionDiv.style.backgroundColor = 'rgba(255, 255, 255, 0.1)'; // Defined in CSS
  
      overlayDiv.appendChild(selectionDiv);
      document.body.appendChild(overlayDiv);
  
      // Add event listeners specifically for the overlay interaction
      overlayDiv.addEventListener('mousedown', handleMouseDown);
      // Listen on document for mouse move/up to capture events outside the overlay
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      // Add escape key listener *only* when overlay is active
      document.addEventListener('keydown', handleEscapeKey);
  
      console.log("Overlay created and listeners added.");
    }
  
    function handleMouseDown(event) {
      // Only react to left mouse button
      if (event.button !== 0) return;
  
      event.preventDefault();
      event.stopPropagation();
  
      isDragging = true;
      startX = event.clientX;
      startY = event.clientY;
      selectionDiv.style.left = startX + 'px';
      selectionDiv.style.top = startY + 'px';
      selectionDiv.style.width = '0px';
      selectionDiv.style.height = '0px';
      selectionDiv.style.display = 'block';
      console.log(`Mouse Down at (${startX}, ${startY})`);
    }
  
    function handleMouseMove(event) {
      if (!isDragging) return;
      // No preventDefault/stopPropagation here, might interfere with page scrolling if needed? Test this.
      // event.preventDefault(); // Prevent text selection
      // event.stopPropagation();
  
      endX = event.clientX;
      endY = event.clientY;
  
      const left = Math.min(startX, endX);
      const top = Math.min(startY, endY);
      const width = Math.abs(endX - startX);
      const height = Math.abs(endY - startY);
  
      selectionDiv.style.left = left + 'px';
      selectionDiv.style.top = top + 'px';
      selectionDiv.style.width = width + 'px';
      selectionDiv.style.height = height + 'px';
    }
  
    function handleMouseUp(event) {
       // Only react to left mouse button release corresponding to drag start
      if (!isDragging || event.button !== 0) return;
  
      isDragging = false;
      // Use the final coordinates from the last mousemove event or current if no move
      endX = event.clientX;
      endY = event.clientY;
  
      const finalX = Math.min(startX, endX);
      const finalY = Math.min(startY, endY);
      const finalWidth = Math.abs(endX - startX);
      const finalHeight = Math.abs(endY - startY);
  
      console.log(`Mouse Up. Final coords: x=${finalX}, y=${finalY}, w=${finalWidth}, h=${finalHeight}`);
  
      cleanupOverlay(); // Remove UI and interaction listeners
  
      // Send coordinates if selection is valid
      if (finalWidth > 5 && finalHeight > 5) {
          const dpr = window.devicePixelRatio || 1; // Get DPR here
          const scrollPercentage = (window.scrollY / (document.documentElement.scrollHeight - window.innerHeight)) * 100;
          console.log("Sending capture request to background script with DPR:", dpr);
          chrome.runtime.sendMessage({
              action: "captureSelectedArea",
              coords: {
                  x: finalX,
                  y: finalY,
                  width: finalWidth,
                  height: finalHeight,
                  devicePixelRatio: dpr // Send DPR for accurate cropping
              },
              url: window.location.href,
              scrollPercentage: isNaN(scrollPercentage) ? 0 : scrollPercentage
          }, response => {
             if (chrome.runtime.lastError) {
                 console.error("Error sending message to background:", chrome.runtime.lastError.message);
                  snippingInProgress = false; // Reset flag on error
             } else {
                 console.log("Coordinates sent to background script.");
                 // Always cleanup overlay and reset flag after snip
                 cleanupOverlay();
                 snippingInProgress = false;
             }
         });
      } else {
          console.log("Selection too small, capture cancelled.");
          snippingInProgress = false; // Reset flag
          chrome.runtime.sendMessage({ action: "captureCancelled" }); // Inform background
      }
    }
  
    // Listener specifically for the Escape key during snipping
    function handleEscapeKey(event) {
        if (event.key === "Escape") {
          console.log("Escape key pressed, cancelling selection.");
          event.preventDefault();
          event.stopPropagation();
          isDragging = false; // Stop potential drag
          cleanupOverlay(); // Remove UI
          snippingInProgress = false; // Reset flag
          chrome.runtime.sendMessage({ action: "captureCancelled" }); // Inform background
        }
    }
  
    // Cleanup UI and overlay-specific listeners
    function cleanupOverlay() {
      console.log("Cleaning up overlay and interaction listeners.");
    if (overlayDiv) {
      overlayDiv.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('keydown', handleEscapeKey);
      overlayDiv.remove();
      overlayDiv = null;
      selectionDiv = null;
    }
    snippingInProgress = false; // Extra safety: always reset flag
    isDragging = false;
    }
  
  })(); // End of IIFE