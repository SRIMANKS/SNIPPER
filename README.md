# Quick Snipper - Screenshot Extension

A Chrome extension that lets you take screenshots by pressing **Shift** twice quickly!

## ✨ Features

- **Double Shift Activation**: Press Shift twice quickly to activate screenshot mode
- **Select Any Area**: Drag to select any portion of your screen
- **No Download Popups**: Screenshots are saved directly to the extension's storage
- **Built-in Gallery**: View, download, and manage all your screenshots
- **Organize by Folders**: Categorize screenshots into custom folders
- **Quick Actions**: Copy to clipboard or download individual screenshots
- **Privacy Focused**: All data stays local in your browser

## 🚀 How to Use

### Taking Screenshots

1. **Activate**: Press **Shift** key twice quickly on any webpage
2. **Select**: Click and drag to select the area you want to capture
3. **Done**: Release to capture - the screenshot is automatically saved!
4. **Cancel**: Press **Esc** to cancel at any time

### Viewing Screenshots

1. Click the extension icon in your toolbar
2. Click "📸 View Gallery" button
3. Browse all your saved screenshots

### Gallery Features

- **View Full Size**: Click any screenshot to view it full screen
- **Download**: Save individual screenshots to your Downloads folder
- **Copy**: Copy screenshot directly to clipboard
- **Delete**: Remove individual screenshots
- **Clear All**: Delete all screenshots at once

## ⚙️ Settings

Access settings by clicking the extension icon:

- **Save Subfolder**: Organize screenshots into folders (e.g., "Work", "Personal/Projects")
- Leave blank to save all screenshots in the default "QuickSnips" folder

## 🔐 Privacy

- All screenshots are stored **locally** in your browser using IndexedDB
- No data is ever sent to external servers
- No tracking or analytics
- You have complete control over your data

## 📝 Notes

- Screenshots are saved in PNG format
- Storage is limited by your browser's IndexedDB quota (typically several GB)
- Inactive tabs cannot be captured (browser security limitation)
- Works on all websites (subject to Chrome's security policies)

## 🛠️ Installation

1. Download or clone this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top right)
4. Click "Load unpacked"
5. Select the extension folder

## 📋 Permissions Explained

- **activeTab**: To capture the visible tab
- **scripting**: To inject the screenshot overlay
- **storage**: To save your settings
- **offscreen**: To process images in the background
- **notifications**: To notify you when screenshots are saved

## 🐛 Troubleshooting

**Double Shift not working?**
- Make sure you're not in an input field or textarea
- Try adjusting the timing of your double-press
- Check browser console for errors

**Gallery not loading?**
- Refresh the page
- Check if you have any screenshots saved
- Check browser console for errors

**Screenshot appears blank?**
- Some websites may block screenshot functionality
- Try refreshing the page and trying again

## 📄 License

MIT License - Feel free to use and modify!

## 🙏 Credits

Created with ❤️ for productivity enthusiasts who love quick shortcuts!



<script src="https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/6.0.1/tesseract.min.js" integrity="sha512-x3WuOingc6Q+P7pb4dV+MFLvfjIzTzk+e/HZwSdeIZ5VT5PEA67LMn60Tp3G7cj4pYVbdsPF0zjFqafDt/gOnA==" crossorigin="anonymous" referrerpolicy="no-referrer"></script>