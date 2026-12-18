# Hash Extractor

A Chrome extension (Manifest V3) that scans the current web page and pulls out
file hashes and external links in one click, so you don't have to copy IOCs by hand.

Built for malware analysts and threat researchers who collect IOCs from
blog posts and reports.

## What it does

- **Scans the whole page**, including iframes and JavaScript-rendered content.
- **Extracts file hashes** and groups them by type: **MD5**, **SHA1** and **SHA256**.
- **Filters false positives**: pure-number strings and repeated-character
  strings such as `0000...` are ignored, and only exact-length hex strings count.
- **Lists external links** (links that point away from the scanned site),
  grouped by domain. **GitHub links** (`github.com`, `gist.github.com`,
  `raw.githubusercontent.com`, `*.github.io`) get their own group at the top.
- **Copy or download** results: per group, all at once, or as a `.txt` file.

## Installation
[⬇️ Download latest release](../../releases/latest)

The extension isn't on the Chrome Web Store, so you load it manually.

1. Clone or download this repository:
   ```bash
   git clone https://github.com/<your-username>/hash-extractor.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the project folder (the one containing `manifest.json`).
5. Pin the extension from the puzzle-piece menu for quick access.

Works in other Chromium browsers (Edge, Brave) the same way.

## How to use

1. Open a page that contains IOCs, for example a threat report or blog post.
2. Click the **Hash Extractor** icon.
3. Press **Scan page**.
4. In the **Hashes** tab you'll see MD5, SHA1 and SHA256 listed separately,
   each with a count.
   - Click a single hash to copy it.
   - Use a group's **Copy** button to copy every hash of that type.
   - Use **Copy all** to copy everything, or **Download .txt** to save it.
5. Switch to the **External links** tab to see outbound links grouped by domain.
   - The **GitHub** group is shown first. IOC lists are often hosted in a GitHub repo.
   - Click a link to open it in a new tab.
   - Use **Copy** or **Download .txt** to export the links.

### Typical workflow

1. Scan a blog post, then open the **External links** tab.
2. Open the GitHub IOC repo link from the GitHub group.
3. Scan that page to collect all the hashes.
4. Click **Download .txt** and feed the file to your hash-checking tools.

### Output format

Downloads use `#` headings, so tools that ignore comment lines can read them directly:

```
# MD5
d41d8cd98f00b204e9800998ecf8427e

# SHA256
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
```

## Project structure

```
hash-extractor/
├── manifest.json     # extension config (MV3)
├── extractor.js      # runs inside the page: finds hashes and links
├── popup.html        # popup layout
├── popup.css         # popup styling
├── popup.js          # scan button, tabs, grouping, copy/download
└── icons/            # 16, 48 and 128 px icons
```

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | Access the tab you are on, only when you click the icon |
| `scripting` | Inject `extractor.js` into that page to read its content |

No data leaves your browser. Nothing is sent to any server.

## Limitations

- Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and the
  built-in PDF viewer, so scanning fails there.
- Pages that load IOCs only after scrolling or clicking need to be expanded
  first, then scanned again.
- Hashes in images or screenshots are not detected.
